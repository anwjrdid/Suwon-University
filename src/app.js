import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { PETITION_CONFIG } from '../config/petition.js';
import {
  sha256,
  createEmailVerification,
  deleteEmailVerification,
  getRecentVerificationTimes,
  verifyOtpCode,
  verifyMagicToken,
  createSession,
  getSessionByToken,
  deleteSessionByToken,
  extendSession,
  createAdminSession,
  getAdminSessionByToken,
  deleteAdminSessionByToken,
  getPetitionCount,
  getPetitionByEmail,
  getPetitionByStudentId,
  getPetitionInternalByEmail,
  getCollegeRankings,
  createPetition,
  updatePetitionByEmail,
  deletePetitionByEmail,
  listAllPetitions,
  getPetitionFileById,
  createCertificateUploadUrl,
  verifyCertificateExists,
  removeCertificate,
  createSignedCertificateUrl,
  createSignedCertificateUrls
} from './db.js';
import { sendVerificationEmail } from './mailer.js';
import { createGoogleLogin, exchangeGoogleCode } from './googleAuth.js';

const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || 'suwon.ac.kr').toLowerCase().trim();
// 로그아웃 전까지 같은 브라우저에서 로그인 유지 (365일 + 접속 시 자동 연장)
const SESSION_TTL_HOURS = 24 * 365;
const OTP_TTL_MINUTES = Number(process.env.OTP_TTL_MINUTES || 30);
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'suwon-admin-2026';
const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const USER_COOKIE = 'suwon_petition_session';
const ADMIN_COOKIE = 'suwon_petition_admin';
const GOOGLE_VERIFIER_COOKIE = 'suwon_petition_google';
const GOOGLE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: IS_PROD,
  path: '/api/auth/google'
};

const publicDir = path.resolve(process.cwd(), 'public');
const MAX_CERT_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_SIG_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
]);
const ALLOWED_SIG_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_SIG_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function normalizeAndValidateEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const parts = email.split('@');
  if (parts.length !== 2) {
    return { ok: false, reason: '올바른 이메일 주소를 입력해 주세요.' };
  }
  const [localPart, domain] = parts;
  if (!localPart || !/^[a-z0-9._%+-]{1,64}$/.test(localPart)) {
    return { ok: false, reason: '이메일 형식이 올바르지 않습니다.' };
  }
  if (
    !domain ||
    domain.length > 253 ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return { ok: false, reason: '올바른 이메일 도메인을 입력해 주세요.' };
  }
  return { ok: true, email };
}

function getBaseUrl(req) {
  if (process.env.APP_BASE_URL) {
    return process.env.APP_BASE_URL.replace(/\/+$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
}

function getUserStoragePrefix(email) {
  return sha256(email).slice(0, 16);
}

function setSessionCookie(res, token, expiresAt) {
  const maxAge = Math.max(0, expiresAt - Date.now());
  res.cookie(USER_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    maxAge,
    expires: new Date(expiresAt),
    path: '/'
  });
}

function setAdminCookie(res, token, expiresAt) {
  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    expires: new Date(expiresAt),
    path: '/'
  });
}

function handleServerError(res, err, fallbackMessage) {
  if (err?.code === 'SUPABASE_NOT_CONFIGURED') {
    return res.status(503).json({ error: err.message });
  }
  console.error('[server error]', err);
  return res.status(500).json({ error: fallbackMessage });
}

async function requireUser(req, res, next) {
  try {
    const token = req.cookies?.[USER_COOKIE];
    const session = await getSessionByToken(token);
    if (!session) {
      return res.status(401).json({ error: '로그인 후 이용해 주세요.' });
    }
    req.userEmail = session.email;
    next();
  } catch (err) {
    return handleServerError(res, err, '세션 확인 중 오류가 발생했습니다.');
  }
}

async function requireAdmin(req, res, next) {
  try {
    const token = req.cookies?.[ADMIN_COOKIE];
    const session = await getAdminSessionByToken(token);
    if (!session) {
      return res.status(401).json({ error: '관리자 로그인이 필요합니다.' });
    }
    next();
  } catch (err) {
    return handleServerError(res, err, '관리자 세션 확인 중 오류가 발생했습니다.');
  }
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: false
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(publicDir));

// ==================== 공개 설정 & 현재 인원수 ====================
app.get('/api/petition/config', async (_req, res) => {
  try {
    const count = await getPetitionCount();
    res.json({
      allowAnyEmail: true,
      allowedDomain: ALLOWED_DOMAIN,
      count,
      petition: PETITION_CONFIG
    });
  } catch (err) {
    handleServerError(res, err, '연서명 설정을 불러오는 중 오류가 발생했습니다.');
  }
});

// ==================== 단과대학별 화력 TOP 3 랭킹 ====================
app.get('/api/petition/rankings', async (_req, res) => {
  try {
    const rankings = await getCollegeRankings(3);
    res.json({
      ok: true,
      ...rankings
    });
  } catch (err) {
    handleServerError(res, err, '단과대학별 참여 현황을 불러오는 중 오류가 발생했습니다.');
  }
});

// ==================== 1회용 이메일 인증 ====================
app.post('/api/auth/request-code', async (req, res) => {
  try {
    const check = normalizeAndValidateEmail(req.body?.email);
    if (!check.ok) {
      return res.status(400).json({ error: check.reason });
    }

    const email = check.email;
    const recent = await getRecentVerificationTimes(email, MAX_SENDS_PER_HOUR);
    const nextAllowedAt = Math.max(
      recent.length ? recent[0] + RESEND_COOLDOWN_MS : 0,
      recent.length >= MAX_SENDS_PER_HOUR ? recent.at(-1) + 60 * 60 * 1000 : 0
    );
    const waitSec = Math.ceil((nextAllowedAt - Date.now()) / 1000);
    if (waitSec > 0) {
      const waitText = waitSec > 60 ? `${Math.ceil(waitSec / 60)}분` : `${waitSec}초`;
      return res.status(429).json({
        error: `이미 인증 메일을 보냈습니다. 먼저 받은 메일의 코드도 사용할 수 있으니 메일함과 스팸함을 확인해 주세요. (${waitText} 후 재발송 가능)`,
        retryAfterSec: waitSec
      });
    }

    const { id, code, token, expiresAt } = await createEmailVerification(email, OTP_TTL_MINUTES);
    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-link?token=${encodeURIComponent(token)}`;

    let mailResult;
    try {
      mailResult = await sendVerificationEmail({
        to: email,
        code,
        verifyUrl,
        ttlMinutes: OTP_TTL_MINUTES
      });
    } catch (err) {
      console.error('[mail send error]', err);
      await deleteEmailVerification(id);
      return res.status(503).json({
        error: '지금은 인증 메일을 보낼 수 없습니다. 구글 로그인을 이용하거나 잠시 후 다시 시도해 주세요.'
      });
    }

    res.json({
      ok: true,
      email,
      expiresAt,
      ttlMinutes: OTP_TTL_MINUTES,
      retryAfterSec: RESEND_COOLDOWN_MS / 1000,
      message: `${email}로 1회용 인증 메시지를 발송했습니다. 메일함을 확인해 주세요.`,
      ...(mailResult.devMode
        ? {
            devMode: true,
            devCode: mailResult.devCode,
            devVerifyUrl: mailResult.devVerifyUrl
          }
        : {})
    });
  } catch (err) {
    handleServerError(
      res,
      err,
      '인증 메일 발송 중 오류가 발생했습니다. SMTP 또는 Supabase 설정을 확인해 주세요.'
    );
  }
});

app.post('/api/auth/verify-code', async (req, res) => {
  try {
    const check = normalizeAndValidateEmail(req.body?.email);
    if (!check.ok) {
      return res.status(400).json({ error: check.reason });
    }

    const code = String(req.body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: '6자리 숫자 인증코드를 입력해 주세요.' });
    }

    const result = await verifyOtpCode(check.email, code);
    if (!result.ok) {
      return res.status(400).json({ error: result.reason });
    }

    const session = await createSession(result.email, SESSION_TTL_HOURS);
    setSessionCookie(res, session.token, session.expiresAt);

    const [submission, count] = await Promise.all([
      getPetitionByEmail(result.email),
      getPetitionCount()
    ]);

    res.json({
      ok: true,
      email: result.email,
      submission,
      count
    });
  } catch (err) {
    handleServerError(res, err, '인증 확인 중 오류가 발생했습니다.');
  }
});

app.get('/api/auth/verify-link', async (req, res) => {
  try {
    const token = String(req.query?.token || '').trim();
    if (!token) {
      return res.redirect('/?authError=' + encodeURIComponent('유효하지 않은 인증 링크입니다.'));
    }

    const result = await verifyMagicToken(token);
    if (!result.ok) {
      return res.redirect('/?authError=' + encodeURIComponent(result.reason));
    }

    const session = await createSession(result.email, SESSION_TTL_HOURS);
    setSessionCookie(res, session.token, session.expiresAt);
    return res.redirect('/?verified=1');
  } catch (err) {
    console.error('[verify-link error]', err);
    return res.redirect(
      '/?authError=' + encodeURIComponent('인증 링크 처리 중 오류가 발생했습니다.')
    );
  }
});

// ==================== 구글 로그인 (Supabase Auth) ====================
app.get('/api/auth/google', (req, res) => {
  try {
    // 쿠키를 심은 주소로 그대로 돌아와야 하므로 현재 접속 주소를 사용
    // (허용 여부는 Supabase의 Redirect URLs 목록에서 검사)
    const callbackUrl = `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
    const { verifier, authorizeUrl } = createGoogleLogin(callbackUrl);
    res.cookie(GOOGLE_VERIFIER_COOKIE, verifier, {
      ...GOOGLE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000
    });
    res.set('Cache-Control', 'no-store');
    return res.redirect(authorizeUrl);
  } catch (err) {
    console.error('[google login error]', err);
    return res.redirect(
      '/?authError=' + encodeURIComponent('구글 로그인을 시작할 수 없습니다. 이메일 로그인을 이용해 주세요.')
    );
  }
});

app.get('/api/auth/google/callback', async (req, res) => {
  const fail = (message) => res.redirect('/?authError=' + encodeURIComponent(message));
  res.set('Cache-Control', 'no-store');
  res.clearCookie(GOOGLE_VERIFIER_COOKIE, GOOGLE_COOKIE_OPTIONS);

  try {
    const code = typeof req.query?.code === 'string' ? req.query.code : '';
    const verifier = req.cookies?.[GOOGLE_VERIFIER_COOKIE];
    if (req.query?.error) {
      console.error('[google callback]', req.query.error, req.query.error_description);
      return fail('구글 로그인이 취소되었거나 완료되지 않았습니다.');
    }
    if (!code || !verifier) {
      return fail('구글 로그인 요청이 만료되었습니다. 다시 시도해 주세요.');
    }

    const googleEmail = await exchangeGoogleCode(code, verifier);
    const check = normalizeAndValidateEmail(googleEmail);
    if (!check.ok) {
      return fail('구글 계정의 이메일을 확인할 수 없습니다. 이메일 로그인을 이용해 주세요.');
    }

    const session = await createSession(check.email, SESSION_TTL_HOURS);
    setSessionCookie(res, session.token, session.expiresAt);
    return res.redirect('/?verified=google');
  } catch (err) {
    console.error('[google callback error]', err);
    return fail('구글 로그인 처리 중 오류가 발생했습니다. 다시 시도해 주세요.');
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const token = req.cookies?.[USER_COOKIE];
    const [session, count] = await Promise.all([
      getSessionByToken(token),
      getPetitionCount()
    ]);

    if (!session) {
      return res.json({
        authenticated: false,
        count
      });
    }

    // 남은 만료 기간이 330일 미만이면 자동으로 365일 연장 (로그아웃 전까지 로그인 유지)
    const remainMs = new Date(session.expires_at).getTime() - Date.now();
    const refreshThresholdMs = 330 * 24 * 60 * 60 * 1000;
    if (remainMs < refreshThresholdMs) {
      const nextExpiresAt = await extendSession(session.id, SESSION_TTL_HOURS);
      setSessionCookie(res, token, nextExpiresAt);
    }

    const submission = await getPetitionByEmail(session.email);
    return res.json({
      authenticated: true,
      email: session.email,
      submission,
      count
    });
  } catch (err) {
    handleServerError(res, err, '로그인 상태를 확인하는 중 오류가 발생했습니다.');
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const token = req.cookies?.[USER_COOKIE];
    await deleteSessionByToken(token);
    res.clearCookie(USER_COOKIE, { path: '/' });
    res.json({ ok: true });
  } catch (err) {
    handleServerError(res, err, '로그아웃 처리 중 오류가 발생했습니다.');
  }
});

// ==================== 재학증명서 / 자필 서명 Supabase Storage Signed Upload URL ====================
app.post('/api/petition/upload-url', requireUser, async (req, res) => {
  try {
    const kind = req.body?.kind === 'signature' ? 'signature' : 'certificate';
    const filename = String(req.body?.filename || '').trim();
    const mimeType = String(req.body?.mimeType || '').trim().toLowerCase();
    const size = Number(req.body?.size || 0);

    const ext = path.extname(filename).toLowerCase();
    const allowedExt = kind === 'signature' ? ALLOWED_SIG_EXTENSIONS : ALLOWED_EXTENSIONS;
    const allowedMime = kind === 'signature' ? ALLOWED_SIG_MIMES : ALLOWED_MIMES;
    const maxSize = kind === 'signature' ? MAX_SIG_SIZE : MAX_CERT_SIZE;

    if (!allowedExt.has(ext) || !allowedMime.has(mimeType)) {
      return res.status(400).json({
        error:
          kind === 'signature'
            ? '자필 서명은 JPG, PNG, WEBP 이미지 형식만 업로드할 수 있습니다.'
            : '재학증명서는 PDF, JPG, PNG, WEBP 형식만 업로드할 수 있습니다.'
      });
    }

    if (!Number.isFinite(size) || size <= 0 || size > maxSize) {
      return res.status(400).json({
        error:
          kind === 'signature'
            ? '자필 서명 이미지 크기는 최대 5MB까지 가능합니다.'
            : '재학증명서 파일 크기는 1바이트 이상 최대 10MB 이하만 가능합니다.'
      });
    }

    const prefix = getUserStoragePrefix(req.userEmail);
    const filePrefix = kind === 'signature' ? 'sig-' : '';
    const storagePath = `${prefix}/${filePrefix}${Date.now()}-${crypto.randomUUID()}${ext}`;
    const signed = await createCertificateUploadUrl(storagePath);

    res.json({
      ok: true,
      kind,
      signedUrl: signed.signedUrl,
      token: signed.token,
      path: signed.path || storagePath
    });
  } catch (err) {
    handleServerError(res, err, '파일 업로드 준비 중 오류가 발생했습니다.');
  }
});

// ==================== 연서명 제출 ====================
app.post('/api/petition/submit', requireUser, async (req, res) => {
  const certificatePath = String(req.body?.certificatePath || '').trim();
  const signaturePath = String(req.body?.signaturePath || '').trim();

  try {
    const existing = await getPetitionByEmail(req.userEmail);
    if (existing) {
      await removeCertificate(certificatePath);
      if (signaturePath) await removeCertificate(signaturePath);
      return res.status(409).json({
        error: '이미 연서명을 제출하셨습니다. (이메일 및 학번당 1회만 참여 가능)'
      });
    }

    const name = String(req.body?.name || '').trim();
    const studentId = String(req.body?.studentId || '').trim();
    const college = String(req.body?.college || '').trim();
    const certificateOriginalName = String(req.body?.certificateOriginalName || '').trim();
    const certificateMime = String(req.body?.certificateMime || '').trim().toLowerCase();
    const certificateSize = Number(req.body?.certificateSize || 0);
    const petitionAgreementText = String(req.body?.petitionAgreementText || '').trim();
    const petitionAgreed = Boolean(req.body?.petitionAgreed);
    const privacyAgreed = Boolean(req.body?.privacyAgreed);

    if (!name || name.length < 2 || name.length > 50) {
      return res.status(400).json({ error: '이름을 정확히 입력해 주세요. (2~50자)' });
    }
    if (!studentId || !/^[0-9A-Za-z-]{4,20}$/.test(studentId)) {
      return res.status(400).json({ error: '학번을 정확히 입력해 주세요.' });
    }
    const duplicateStudent = await getPetitionByStudentId(studentId);
    if (duplicateStudent) {
      await removeCertificate(certificatePath);
      if (signaturePath) await removeCertificate(signaturePath);
      return res.status(409).json({
        error:
          '이미 연서명에 참여한 학번입니다. 이전에 다른 이메일로 참여하셨다면 로그아웃 후 그 이메일로 로그인해 주세요. (1인 1회만 참여 가능)'
      });
    }
    if (!college || college.length > 80) {
      return res.status(400).json({ error: '소속대학을 선택하거나 입력해 주세요.' });
    }

    const expectedPrefix = `${getUserStoragePrefix(req.userEmail)}/`;
    if (
      !certificatePath ||
      !certificatePath.startsWith(expectedPrefix) ||
      certificatePath.includes('..') ||
      !certificateOriginalName ||
      !ALLOWED_MIMES.has(certificateMime) ||
      !Number.isFinite(certificateSize) ||
      certificateSize <= 0 ||
      certificateSize > MAX_CERT_SIZE
    ) {
      return res.status(400).json({ error: '유효한 재학증명서 파일 정보가 필요합니다.' });
    }

    const existsInStorage = await verifyCertificateExists(certificatePath);
    if (!existsInStorage) {
      return res.status(400).json({
        error: '재학증명서 파일 업로드가 완료되지 않았습니다. 다시 시도해 주세요.'
      });
    }

    // 선택 항목: 자필 서명 이미지 검증
    let signatureFields = {};
    if (signaturePath) {
      const signatureOriginalName = String(req.body?.signatureOriginalName || '').trim();
      const signatureMime = String(req.body?.signatureMime || '').trim().toLowerCase();
      const signatureSize = Number(req.body?.signatureSize || 0);

      if (
        !signaturePath.startsWith(expectedPrefix) ||
        signaturePath.includes('..') ||
        !signatureOriginalName ||
        !ALLOWED_SIG_MIMES.has(signatureMime) ||
        !Number.isFinite(signatureSize) ||
        signatureSize <= 0 ||
        signatureSize > MAX_SIG_SIZE
      ) {
        return res.status(400).json({ error: '유효한 자필 서명 이미지 정보가 필요합니다.' });
      }

      const sigExists = await verifyCertificateExists(signaturePath);
      if (!sigExists) {
        return res.status(400).json({
          error: '자필 서명 이미지 업로드가 완료되지 않았습니다. 다시 시도해 주세요.'
        });
      }

      signatureFields = {
        signaturePath,
        signatureOriginalName: signatureOriginalName.replace(/[\r\n\0]/g, '').slice(0, 200),
        signatureMime,
        signatureSize
      };
    }

    if (!petitionAgreed) {
      return res.status(400).json({ error: '연서명 내용에 동의해 주셔야 제출할 수 있습니다.' });
    }
    if (!petitionAgreementText || petitionAgreementText.length < 5 || petitionAgreementText.length > 2000) {
      return res.status(400).json({ error: '연서 동의글을 5자 이상 2,000자 이하로 작성해 주세요.' });
    }
    if (!privacyAgreed) {
      return res.status(400).json({
        error: '개인정보 수집 및 이용안내에 동의해 주셔야 제출할 수 있습니다.'
      });
    }

    const saved = await createPetition({
      email: req.userEmail,
      name,
      studentId,
      college,
      certificatePath,
      certificateOriginalName: certificateOriginalName.replace(/[\r\n\0]/g, '').slice(0, 200),
      certificateMime,
      certificateSize,
      ...signatureFields,
      petitionAgreementText,
      petitionAgreed: true,
      privacyAgreed: true
    });

    const [submission, count] = await Promise.all([
      getPetitionByEmail(req.userEmail),
      getPetitionCount()
    ]);

    return res.status(201).json({
      ok: true,
      id: saved.id,
      submission,
      count,
      message: '연서명이 정상적으로 제출되었습니다. 참여해 주셔서 감사합니다.'
    });
  } catch (err) {
    if (err?.pgCode === '23505') {
      await removeCertificate(certificatePath);
      if (signaturePath) await removeCertificate(signaturePath);
      return res.status(409).json({
        error: '이미 연서명을 제출하셨습니다. (이메일 및 학번당 1회만 참여 가능)'
      });
    }
    handleServerError(res, err, '연서명 저장 중 오류가 발생했습니다.');
  }
});

// ==================== 내 연서명 수정 ====================
app.put('/api/petition/me', requireUser, async (req, res) => {
  const newCertPath = String(req.body?.certificatePath || '').trim();
  const newSigPath = String(req.body?.signaturePath || '').trim();

  try {
    const existing = await getPetitionInternalByEmail(req.userEmail);
    if (!existing) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(404).json({ error: '수정할 연서명 제출 내역이 없습니다.' });
    }

    const name = String(req.body?.name || '').trim();
    const studentId = String(req.body?.studentId || '').trim();
    const college = String(req.body?.college || '').trim();
    const petitionAgreementText = String(req.body?.petitionAgreementText || '').trim();
    const petitionAgreed = Boolean(req.body?.petitionAgreed);
    const privacyAgreed = Boolean(req.body?.privacyAgreed);
    const clearSignature = Boolean(req.body?.clearSignature);

    if (!name || name.length < 2 || name.length > 50) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({ error: '이름을 정확히 입력해 주세요. (2~50자)' });
    }
    if (!studentId || !/^[0-9A-Za-z-]{4,20}$/.test(studentId)) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({ error: '학번을 정확히 입력해 주세요.' });
    }
    const duplicateStudent = await getPetitionByStudentId(studentId);
    if (duplicateStudent && duplicateStudent.email !== req.userEmail) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(409).json({
        error: '이미 다른 계정으로 등록된 학번입니다. 본인의 학번을 정확히 입력해 주세요.'
      });
    }
    if (!college || college.length > 80) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({ error: '소속대학을 선택하거나 입력해 주세요.' });
    }
    if (!petitionAgreed) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({ error: '연서명 내용에 동의해 주셔야 수정할 수 있습니다.' });
    }
    if (!petitionAgreementText || petitionAgreementText.length < 5 || petitionAgreementText.length > 2000) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({ error: '연서 동의글을 5자 이상 2,000자 이하로 작성해 주세요.' });
    }
    if (!privacyAgreed) {
      if (newCertPath) await removeCertificate(newCertPath);
      if (newSigPath) await removeCertificate(newSigPath);
      return res.status(400).json({
        error: '개인정보 수집 및 이용안내에 동의해 주셔야 수정할 수 있습니다.'
      });
    }

    const expectedPrefix = `${getUserStoragePrefix(req.userEmail)}/`;
    const updatePayload = {
      name,
      studentId,
      college,
      petitionAgreementText,
      petitionAgreed: true,
      privacyAgreed: true,
      clearSignature
    };

    // 새 재학증명서를 첨부한 경우에만 파일 교체
    if (newCertPath) {
      const certificateOriginalName = String(req.body?.certificateOriginalName || '').trim();
      const certificateMime = String(req.body?.certificateMime || '').trim().toLowerCase();
      const certificateSize = Number(req.body?.certificateSize || 0);

      if (
        !newCertPath.startsWith(expectedPrefix) ||
        newCertPath.includes('..') ||
        !certificateOriginalName ||
        !ALLOWED_MIMES.has(certificateMime) ||
        !Number.isFinite(certificateSize) ||
        certificateSize <= 0 ||
        certificateSize > MAX_CERT_SIZE
      ) {
        return res.status(400).json({ error: '유효한 재학증명서 파일 정보가 필요합니다.' });
      }

      const existsInStorage = await verifyCertificateExists(newCertPath);
      if (!existsInStorage) {
        return res.status(400).json({
          error: '재학증명서 파일 업로드가 완료되지 않았습니다. 다시 시도해 주세요.'
        });
      }

      updatePayload.certificatePath = newCertPath;
      updatePayload.certificateOriginalName = certificateOriginalName
        .replace(/[\r\n\0]/g, '')
        .slice(0, 200);
      updatePayload.certificateMime = certificateMime;
      updatePayload.certificateSize = certificateSize;
    }

    // 새 자필 서명 이미지를 첨부한 경우 교체
    if (newSigPath) {
      const signatureOriginalName = String(req.body?.signatureOriginalName || '').trim();
      const signatureMime = String(req.body?.signatureMime || '').trim().toLowerCase();
      const signatureSize = Number(req.body?.signatureSize || 0);

      if (
        !newSigPath.startsWith(expectedPrefix) ||
        newSigPath.includes('..') ||
        !signatureOriginalName ||
        !ALLOWED_SIG_MIMES.has(signatureMime) ||
        !Number.isFinite(signatureSize) ||
        signatureSize <= 0 ||
        signatureSize > MAX_SIG_SIZE
      ) {
        return res.status(400).json({ error: '유효한 자필 서명 이미지 정보가 필요합니다.' });
      }

      const sigExists = await verifyCertificateExists(newSigPath);
      if (!sigExists) {
        return res.status(400).json({
          error: '자필 서명 이미지 업로드가 완료되지 않았습니다. 다시 시도해 주세요.'
        });
      }

      updatePayload.signaturePath = newSigPath;
      updatePayload.signatureOriginalName = signatureOriginalName
        .replace(/[\r\n\0]/g, '')
        .slice(0, 200);
      updatePayload.signatureMime = signatureMime;
      updatePayload.signatureSize = signatureSize;
      updatePayload.clearSignature = false;
    }

    await updatePetitionByEmail(req.userEmail, updatePayload);

    // 교체/삭제 성공 시 기존 파일 정리
    if (newCertPath && existing.certificate_path && existing.certificate_path !== newCertPath) {
      await removeCertificate(existing.certificate_path);
    }
    if (
      (newSigPath || clearSignature) &&
      existing.signature_path &&
      existing.signature_path !== newSigPath
    ) {
      await removeCertificate(existing.signature_path);
    }

    const [submission, count] = await Promise.all([
      getPetitionByEmail(req.userEmail),
      getPetitionCount()
    ]);

    return res.json({
      ok: true,
      submission,
      count,
      message: '연서명 내용이 수정되었습니다.'
    });
  } catch (err) {
    if (newCertPath) await removeCertificate(newCertPath);
    if (newSigPath) await removeCertificate(newSigPath);
    if (err?.pgCode === '23505') {
      return res.status(409).json({
        error: '이미 다른 계정으로 등록된 학번입니다. 본인의 학번을 정확히 입력해 주세요.'
      });
    }
    handleServerError(res, err, '연서명 수정 중 오류가 발생했습니다.');
  }
});

// ==================== 내 연서명 삭제(철회) ====================
app.delete('/api/petition/me', requireUser, async (req, res) => {
  try {
    const deleted = await deletePetitionByEmail(req.userEmail);
    if (!deleted) {
      return res.status(404).json({ error: '삭제할 연서명 제출 내역이 없습니다.' });
    }

    if (deleted.certificate_path) {
      await removeCertificate(deleted.certificate_path);
    }
    if (deleted.signature_path) {
      await removeCertificate(deleted.signature_path);
    }

    const count = await getPetitionCount();
    return res.json({
      ok: true,
      count,
      message: '연서명 제출이 삭제(철회)되었습니다.'
    });
  } catch (err) {
    handleServerError(res, err, '연서명 삭제 중 오류가 발생했습니다.');
  }
});

// ==================== 관리자 페이지 & API ====================
app.get('/icecream', (_req, res) => {
  res.sendFile(path.join(publicDir, 'icecream.html'));
});

// 총학생회 확인용 페이지 (관리자와 같은 비밀번호·API 사용)
app.get('/youngone', (_req, res) => {
  res.sendFile(path.join(publicDir, 'youngone.html'));
});

app.get('/api/admin/me', async (req, res) => {
  try {
    const session = await getAdminSessionByToken(req.cookies?.[ADMIN_COOKIE]);
    res.json({ authenticated: Boolean(session) });
  } catch (err) {
    handleServerError(res, err, '관리자 인증 상태 확인 중 오류가 발생했습니다.');
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const input = String(req.body?.password || '');
    const expectedBuf = Buffer.from(ADMIN_PASSWORD, 'utf8');
    const inputBuf = Buffer.from(input, 'utf8');
    const isMatch =
      expectedBuf.length === inputBuf.length &&
      crypto.timingSafeEqual(expectedBuf, inputBuf);

    if (!isMatch) {
      return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
    }

    const session = await createAdminSession(12);
    setAdminCookie(res, session.token, session.expiresAt);
    res.json({ ok: true });
  } catch (err) {
    handleServerError(res, err, '관리자 로그인 처리 중 오류가 발생했습니다.');
  }
});

app.post('/api/admin/logout', async (req, res) => {
  try {
    await deleteAdminSessionByToken(req.cookies?.[ADMIN_COOKIE]);
    res.clearCookie(ADMIN_COOKIE, { path: '/' });
    res.json({ ok: true });
  } catch (err) {
    handleServerError(res, err, '관리자 로그아웃 중 오류가 발생했습니다.');
  }
});

app.get('/api/admin/submissions', requireAdmin, async (_req, res) => {
  try {
    const items = await listAllPetitions();
    res.json({
      count: items.length,
      items: items.map(({ certificate_path: _c, signature_path: _s, ...rest }) => rest)
    });
  } catch (err) {
    handleServerError(res, err, '제출 목록 조회 중 오류가 발생했습니다.');
  }
});

app.post('/api/admin/certificate-urls', requireAdmin, async (req, res) => {
  try {
    const requestedIds = Array.isArray(req.body?.ids)
      ? new Set(req.body.ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))
      : null;

    const all = await listAllPetitions();
    const target = requestedIds ? all.filter((item) => requestedIds.has(item.id)) : all;
    const paths = [];
    for (const item of target) {
      if (item.certificate_path) paths.push(item.certificate_path);
      if (item.signature_path) paths.push(item.signature_path);
    }
    const urlMap = await createSignedCertificateUrls(paths, 600);

    const items = target.map((item) => ({
      id: item.id,
      email: item.email,
      name: item.name,
      student_id: item.student_id,
      college: item.college,
      certificate_original_name: item.certificate_original_name,
      certificate_mime: item.certificate_mime,
      certificate_size: item.certificate_size,
      signature_original_name: item.signature_original_name || null,
      signature_mime: item.signature_mime || null,
      signature_size: item.signature_size || null,
      petition_agreement_text: item.petition_agreement_text,
      petition_agreed: item.petition_agreed,
      privacy_agreed: item.privacy_agreed,
      created_at: item.created_at,
      updated_at: item.updated_at,
      signedUrl: urlMap.get(item.certificate_path) || null,
      signatureSignedUrl: item.signature_path ? urlMap.get(item.signature_path) || null : null
    }));

    res.json({ ok: true, count: items.length, items });
  } catch (err) {
    handleServerError(res, err, '첨부파일 다운로드 링크 발급 중 오류가 발생했습니다.');
  }
});

app.get('/api/admin/export.csv', requireAdmin, async (_req, res) => {
  try {
    const items = (await listAllPetitions()).sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id
    );
    const headers = [
      '번호',
      '제출일시',
      '학교이메일',
      '이름',
      '학번',
      '소속대학',
      '재학증명서파일명',
      '연서동의글',
      '연서동의여부',
      '개인정보동의여부'
    ];

    const rows = items.map((item, idx) => [
      idx + 1,
      new Date(item.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }),
      item.email,
      item.name,
      item.student_id,
      item.college,
      item.certificate_original_name,
      item.petition_agreement_text,
      item.petition_agreed ? '동의' : '미동의',
      item.privacy_agreed ? '동의' : '미동의'
    ]);

    const csv =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="suwon-petition-submissions.csv"');
    res.send(csv);
  } catch (err) {
    handleServerError(res, err, 'CSV 내보내기 중 오류가 발생했습니다.');
  }
});

app.get('/api/admin/certificate/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: '잘못된 요청입니다.' });
    }

    const fileRecord = await getPetitionFileById(id);
    if (!fileRecord) {
      return res.status(404).json({ error: '제출 내역을 찾을 수 없습니다.' });
    }

    const signedUrl = await createSignedCertificateUrl(fileRecord.certificate_path, 300);
    return res.redirect(signedUrl);
  } catch (err) {
    handleServerError(res, err, '재학증명서 파일을 불러오는 중 오류가 발생했습니다.');
  }
});

app.get('/api/admin/signature/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: '잘못된 요청입니다.' });
    }

    const fileRecord = await getPetitionFileById(id);
    if (!fileRecord || !fileRecord.signature_path) {
      return res.status(404).json({ error: '첨부된 자필 서명 이미지가 없습니다.' });
    }

    const signedUrl = await createSignedCertificateUrl(fileRecord.signature_path, 300);
    return res.redirect(signedUrl);
  } catch (err) {
    handleServerError(res, err, '자필 서명 이미지를 불러오는 중 오류가 발생했습니다.');
  }
});

export default app;
