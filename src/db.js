import crypto from 'node:crypto';
import path from 'node:path';
import { getSupabase, getStorageBucket } from './supabase.js';

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function throwIfError(error, context) {
  if (error) {
    const err = new Error(`${context}: ${error.message}`);
    err.pgCode = error.code;
    throw err;
  }
}

export async function createEmailVerification(email, ttlMinutes = 30) {
  const supabase = getSupabase();
  const expiresAtMs = Date.now() + ttlMinutes * 60 * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const code = generateOtpCode();
  const token = generateToken(32);

  // 메일이 늦게 도착할 수 있으므로 이전 코드는 무효화하지 않고 만료 시각까지 유효하게 둠
  const { data, error: insertErr } = await supabase
    .from('email_verifications')
    .insert({
      email,
      code_hash: sha256(code),
      token_hash: sha256(token),
      expires_at: expiresAtIso
    })
    .select('id')
    .single();
  throwIfError(insertErr, '인증 요청 저장 실패');

  return { id: data.id, code, token, expiresAt: expiresAtMs };
}

// 발송에 실패한 요청은 재발송 제한에 포함되지 않도록 삭제
export async function deleteEmailVerification(id) {
  const supabase = getSupabase();
  const { error } = await supabase.from('email_verifications').delete().eq('id', id);
  throwIfError(error, '인증 요청 삭제 실패');
}

// 로그인에 성공하면 같은 이메일의 남은 코드·링크를 모두 무효화
async function invalidateVerifications(email, usedAtIso) {
  const supabase = getSupabase();
  const { error } = await supabase
    .from('email_verifications')
    .update({ used_at: usedAtIso })
    .eq('email', email)
    .is('used_at', null);
  throwIfError(error, '기존 인증 무효화 실패');
}

// 최근 1시간 동안의 발송 요청 시각 (최신순)
export async function getRecentVerificationTimes(email, limit) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('email_verifications')
    .select('created_at')
    .eq('email', email)
    .gte('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .order('id', { ascending: false })
    .limit(limit);

  throwIfError(error, '최근 인증 조회 실패');
  return (data || []).map((row) => new Date(row.created_at).getTime());
}

export async function verifyOtpCode(email, code) {
  const supabase = getSupabase();
  const nowIso = new Date().toISOString();

  const { data: records, error } = await supabase
    .from('email_verifications')
    .select('id, code_hash, attempts')
    .eq('email', email)
    .is('used_at', null)
    .gt('expires_at', nowIso)
    .order('id', { ascending: false })
    .limit(5);

  throwIfError(error, '인증코드 조회 실패');

  if (!records?.length) {
    return { ok: false, reason: '인증코드가 만료되었거나 없습니다. 인증 메일을 다시 요청해 주세요.' };
  }

  // 시도 횟수는 가장 최근 요청에 누적하고, 초과하면 남은 코드를 모두 무효화
  const latest = records[0];
  if (latest.attempts >= 5) {
    await invalidateVerifications(email, nowIso);
    return { ok: false, reason: '인증 시도 횟수를 초과했습니다. 새 인증 메일을 요청해 주세요.' };
  }

  const inputBuf = Buffer.from(sha256(String(code).trim()), 'hex');
  const matched = records.find((record) => {
    const expectedBuf = Buffer.from(record.code_hash, 'hex');
    return expectedBuf.length === inputBuf.length && crypto.timingSafeEqual(expectedBuf, inputBuf);
  });

  if (!matched) {
    const nextAttempts = latest.attempts + 1;
    await supabase
      .from('email_verifications')
      .update({ attempts: nextAttempts })
      .eq('id', latest.id);
    const remaining = Math.max(0, 5 - nextAttempts);
    return {
      ok: false,
      reason:
        remaining > 0
          ? `인증코드가 일치하지 않습니다. (남은 시도 횟수: ${remaining}회)`
          : '인증 시도 횟수를 초과했습니다. 새 인증 메일을 요청해 주세요.'
    };
  }

  // 1회용 사용 처리 (동시 요청 방지를 위해 used_at IS NULL 조건 포함)
  const { data: updated, error: useErr } = await supabase
    .from('email_verifications')
    .update({ used_at: nowIso })
    .eq('id', matched.id)
    .is('used_at', null)
    .select('id');

  throwIfError(useErr, '인증코드 사용 처리 실패');
  if (!updated || updated.length === 0) {
    return { ok: false, reason: '이미 사용된 인증코드입니다.' };
  }

  await invalidateVerifications(email, nowIso);
  return { ok: true, email };
}

export async function verifyMagicToken(token) {
  const supabase = getSupabase();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tokenHash = sha256(String(token).trim());

  const { data: record, error } = await supabase
    .from('email_verifications')
    .select('id, email, expires_at, used_at')
    .eq('token_hash', tokenHash)
    .limit(1)
    .maybeSingle();

  throwIfError(error, '인증 링크 조회 실패');

  if (!record || record.used_at !== null) {
    return { ok: false, reason: '이미 사용되었거나 유효하지 않은 인증 링크입니다.' };
  }

  if (new Date(record.expires_at).getTime() < nowMs) {
    await supabase
      .from('email_verifications')
      .update({ used_at: nowIso })
      .eq('id', record.id);
    return { ok: false, reason: '만료된 인증 링크입니다. 새 인증 메일을 요청해 주세요.' };
  }

  const { data: updated, error: useErr } = await supabase
    .from('email_verifications')
    .update({ used_at: nowIso })
    .eq('id', record.id)
    .is('used_at', null)
    .select('id');

  throwIfError(useErr, '인증 링크 사용 처리 실패');
  if (!updated || updated.length === 0) {
    return { ok: false, reason: '이미 사용된 인증 링크입니다.' };
  }

  await invalidateVerifications(record.email, nowIso);

  return { ok: true, email: record.email };
}

export async function createSession(email, ttlHours = 24) {
  const supabase = getSupabase();
  const expiresAtMs = Date.now() + ttlHours * 60 * 60 * 1000;
  const token = generateToken(32);

  const { error } = await supabase.from('sessions').insert({
    token_hash: sha256(token),
    email,
    expires_at: new Date(expiresAtMs).toISOString()
  });
  throwIfError(error, '세션 생성 실패');

  return { token, expiresAt: expiresAtMs };
}

export async function getSessionByToken(token) {
  if (!token) return null;
  const supabase = getSupabase();
  const { data: row, error } = await supabase
    .from('sessions')
    .select('id, email, expires_at')
    .eq('token_hash', sha256(token))
    .limit(1)
    .maybeSingle();

  throwIfError(error, '세션 조회 실패');
  if (!row) return null;

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await supabase.from('sessions').delete().eq('id', row.id);
    return null;
  }
  return row;
}

export async function deleteSessionByToken(token) {
  if (!token) return;
  const supabase = getSupabase();
  await supabase.from('sessions').delete().eq('token_hash', sha256(token));
}

export async function extendSession(sessionId, ttlHours = 24 * 365) {
  const supabase = getSupabase();
  const expiresAtMs = Date.now() + ttlHours * 60 * 60 * 1000;
  await supabase
    .from('sessions')
    .update({ expires_at: new Date(expiresAtMs).toISOString() })
    .eq('id', sessionId);
  return expiresAtMs;
}

export async function createAdminSession(ttlHours = 12) {
  const supabase = getSupabase();
  const expiresAtMs = Date.now() + ttlHours * 60 * 60 * 1000;
  const token = generateToken(32);

  const { error } = await supabase.from('admin_sessions').insert({
    token_hash: sha256(token),
    expires_at: new Date(expiresAtMs).toISOString()
  });
  throwIfError(error, '관리자 세션 생성 실패');

  return { token, expiresAt: expiresAtMs };
}

export async function getAdminSessionByToken(token) {
  if (!token) return null;
  const supabase = getSupabase();
  const { data: row, error } = await supabase
    .from('admin_sessions')
    .select('id, expires_at')
    .eq('token_hash', sha256(token))
    .limit(1)
    .maybeSingle();

  throwIfError(error, '관리자 세션 조회 실패');
  if (!row) return null;

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await supabase.from('admin_sessions').delete().eq('id', row.id);
    return null;
  }
  return row;
}

export async function deleteAdminSessionByToken(token) {
  if (!token) return;
  const supabase = getSupabase();
  await supabase.from('admin_sessions').delete().eq('token_hash', sha256(token));
}

export async function getPetitionCount() {
  const supabase = getSupabase();
  const { count, error } = await supabase
    .from('petitions')
    .select('id', { count: 'exact', head: true });

  throwIfError(error, '제출 인원수 조회 실패');
  return Number(count || 0);
}

export async function getPetitionByEmail(email) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select(
      `id, email, name, student_id, college,
       certificate_original_name, certificate_size,
       signature_original_name, signature_size,
       petition_agreement_text, petition_agreed, privacy_agreed, created_at, updated_at`
    )
    .eq('email', email)
    .limit(1)
    .maybeSingle();

  throwIfError(error, '제출 내역 조회 실패');
  return data || null;
}

export async function getPetitionByStudentId(studentId) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select('id, email, student_id')
    .ilike('student_id', String(studentId || '').trim())
    .limit(1)
    .maybeSingle();

  throwIfError(error, '학번 중복 조회 실패');
  return data || null;
}

function normalizeCollegeForRanking(rawCollege) {
  const name = String(rawCollege || '').trim();
  if (!name) return '기타';
  const compact = name.replace(/\s+/g, '').toLowerCase();
  if (
    compact.includes('지능형sw') ||
    compact.includes('지능형소프트웨어') ||
    compact.includes('ict융합')
  ) {
    return '지능형SW융합대학';
  }
  if (compact.includes('융합문화예술')) {
    return '문화예술융합대학';
  }
  if (compact.includes('라이프케어사이언스') || compact.includes('건강과학')) {
    return '라이프케어사이언스대학';
  }
  if (compact === '경상대학') {
    return '경영공학대학';
  }
  if (compact === '공과대학') {
    return '혁신공과대학';
  }
  if (compact === '미술대학') {
    return '디자인앤아트대학';
  }
  if (compact.includes('글로벌비즈니스')) {
    return '글로벌인재대학';
  }
  if (compact === '인문사회대학') {
    return '인문사회융합대학';
  }
  return name;
}

export async function getCollegeRankings(limit = 3) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select('college');

  throwIfError(error, '단과대학별 집계 조회 실패');

  const counts = new Map();
  let totalCount = 0;
  for (const row of data || []) {
    totalCount++;
    const normalized = normalizeCollegeForRanking(row.college);
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
  }

  const sorted = [...counts.entries()]
    .map(([college, count]) => ({ college, count }))
    .sort((a, b) => b.count - a.count || a.college.localeCompare(b.college, 'ko'));

  return {
    totalCount,
    top: sorted.slice(0, limit)
  };
}

export async function getPetitionInternalByEmail(email) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select(
      `id, email, certificate_path, certificate_original_name, certificate_mime, certificate_size,
       signature_path, signature_original_name, signature_mime, signature_size`
    )
    .eq('email', email)
    .limit(1)
    .maybeSingle();

  throwIfError(error, '제출 내부 정보 조회 실패');
  return data || null;
}

export async function updatePetitionByEmail(email, payload) {
  const supabase = getSupabase();
  const updateFields = {
    name: payload.name,
    student_id: payload.studentId,
    college: payload.college,
    petition_agreement_text: payload.petitionAgreementText,
    petition_agreed: Boolean(payload.petitionAgreed),
    privacy_agreed: Boolean(payload.privacyAgreed),
    updated_at: new Date().toISOString()
  };

  if (payload.certificatePath) {
    updateFields.certificate_path = payload.certificatePath;
    updateFields.certificate_original_name = payload.certificateOriginalName;
    updateFields.certificate_mime = payload.certificateMime;
    updateFields.certificate_size = payload.certificateSize;
  }

  if (payload.signaturePath) {
    updateFields.signature_path = payload.signaturePath;
    updateFields.signature_original_name = payload.signatureOriginalName;
    updateFields.signature_mime = payload.signatureMime;
    updateFields.signature_size = payload.signatureSize;
  } else if (payload.clearSignature) {
    updateFields.signature_path = null;
    updateFields.signature_original_name = null;
    updateFields.signature_mime = null;
    updateFields.signature_size = null;
  }

  const { data, error } = await supabase
    .from('petitions')
    .update(updateFields)
    .eq('email', email)
    .select('id')
    .maybeSingle();

  throwIfError(error, '연서명 수정 실패');
  return data || null;
}

export async function deletePetitionByEmail(email) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .delete()
    .eq('email', email)
    .select('id, certificate_path, signature_path')
    .maybeSingle();

  throwIfError(error, '연서명 삭제 실패');
  return data || null;
}

export async function createPetition(payload) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .insert({
      email: payload.email,
      name: payload.name,
      student_id: payload.studentId,
      college: payload.college,
      certificate_path: payload.certificatePath,
      certificate_original_name: payload.certificateOriginalName,
      certificate_mime: payload.certificateMime,
      certificate_size: payload.certificateSize,
      signature_path: payload.signaturePath || null,
      signature_original_name: payload.signatureOriginalName || null,
      signature_mime: payload.signatureMime || null,
      signature_size: payload.signatureSize || null,
      petition_agreement_text: payload.petitionAgreementText,
      petition_agreed: Boolean(payload.petitionAgreed),
      privacy_agreed: Boolean(payload.privacyAgreed)
    })
    .select('id, created_at')
    .single();

  throwIfError(error, '연서명 저장 실패');
  return { id: data.id, createdAt: data.created_at };
}

export async function listAllPetitions() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select(
      `id, email, name, student_id, college,
       certificate_path, certificate_original_name, certificate_mime, certificate_size,
       signature_path, signature_original_name, signature_mime, signature_size,
       petition_agreement_text, petition_agreed, privacy_agreed, created_at, updated_at`
    )
    .order('created_at', { ascending: false });

  throwIfError(error, '전체 제출 목록 조회 실패');
  return data || [];
}

export async function getPetitionFileById(id) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('petitions')
    .select(
      `id, certificate_path, certificate_original_name, certificate_mime,
       signature_path, signature_original_name, signature_mime`
    )
    .eq('id', id)
    .limit(1)
    .maybeSingle();

  throwIfError(error, '첨부파일 정보 조회 실패');
  return data || null;
}

// ==================== Supabase Storage (재학증명서) ====================
export async function createCertificateUploadUrl(storagePath) {
  const supabase = getSupabase();
  const bucket = getStorageBucket();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUploadUrl(storagePath);

  throwIfError(error, '재학증명서 업로드 URL 생성 실패');
  return data; // { signedUrl, token, path }
}

export async function verifyCertificateExists(storagePath) {
  const supabase = getSupabase();
  const bucket = getStorageBucket();
  const folder = path.posix.dirname(storagePath);
  const fileName = path.posix.basename(storagePath);

  const { data, error } = await supabase.storage.from(bucket).list(folder, {
    limit: 100,
    search: fileName
  });

  throwIfError(error, '업로드 파일 확인 실패');
  return Boolean(data?.some((item) => item.name === fileName));
}

export async function removeCertificate(storagePath) {
  if (!storagePath) return;
  try {
    const supabase = getSupabase();
    const bucket = getStorageBucket();
    await supabase.storage.from(bucket).remove([storagePath]);
  } catch {
    // 정리 실패는 무시
  }
}

export async function downloadCertificateBuffer(storagePath) {
  const supabase = getSupabase();
  const bucket = getStorageBucket();
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  throwIfError(error, '재학증명서 다운로드 실패');
  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function createSignedCertificateUrl(storagePath, expiresInSec = 600) {
  const supabase = getSupabase();
  const bucket = getStorageBucket();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, expiresInSec);

  throwIfError(error, '재학증명서 다운로드 링크 생성 실패');
  return data.signedUrl;
}

export async function createSignedCertificateUrls(storagePaths, expiresInSec = 600) {
  if (!storagePaths.length) return new Map();
  const supabase = getSupabase();
  const bucket = getStorageBucket();
  const map = new Map();

  // Supabase createSignedUrls를 100개 단위로 배치 호출
  const chunkSize = 100;
  for (let i = 0; i < storagePaths.length; i += chunkSize) {
    const chunk = storagePaths.slice(i, i + chunkSize);
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(chunk, expiresInSec);

    throwIfError(error, '재학증명서 일괄 다운로드 링크 생성 실패');
    for (const entry of data || []) {
      if (entry.path && entry.signedUrl) {
        map.set(entry.path, entry.signedUrl);
      }
    }
  }
  return map;
}
