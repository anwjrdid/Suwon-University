import nodemailer from 'nodemailer';

function readSmtpConfigs() {
  const configs = [];
  const baseHost = process.env.SMTP_HOST?.trim();
  const basePort = Number(process.env.SMTP_PORT || 587);
  const baseSecure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';

  const prefixes = ['SMTP', 'SMTP2', 'SMTP3', 'SMTP4', 'SMTP5'];
  for (const prefix of prefixes) {
    const user = process.env[`${prefix}_USER`]?.trim();
    const pass = process.env[`${prefix}_PASS`]?.trim();
    if (!user || !pass) continue;

    const host = process.env[`${prefix}_HOST`]?.trim() || baseHost;
    if (!host) continue;

    const portRaw = process.env[`${prefix}_PORT`];
    const port = portRaw !== undefined && portRaw !== '' ? Number(portRaw) : basePort;
    const secureRaw = process.env[`${prefix}_SECURE`];
    const secure =
      secureRaw !== undefined && secureRaw !== ''
        ? String(secureRaw).toLowerCase() === 'true'
        : baseSecure;
    const from = process.env[`${prefix}_FROM`]?.trim() || `수원대학교 연서명 <${user}>`;

    configs.push({
      label: prefix,
      host,
      port,
      secure,
      user,
      pass,
      from
    });
  }

  return configs;
}

// 실패한 계정을 잠시 건너뛰기 위한 기록 (서버 인스턴스 메모리에만 유지)
const skipUntil = new Map();
const LIMIT_SKIP_MS = 60 * 60 * 1000;
const ERROR_SKIP_MS = 5 * 60 * 1000;

function isDailyLimitError(err) {
  return /5\.4\.5|sending limit/i.test(`${err?.response || ''} ${err?.message || ''}`);
}

export async function sendVerificationEmail({ to, code, verifyUrl, ttlMinutes }) {
  const mailMode = (process.env.MAIL_MODE || 'dev').toLowerCase();
  const smtpConfigs = mailMode === 'smtp' ? readSmtpConfigs() : [];

  const subject = `[수원대학교 연서명] 1회용 이메일 인증코드 (${code})`;
  const text = [
    '안녕하세요, 수원대학교 연서명 페이지입니다.',
    '',
    '아래 1회용 6자리 인증코드를 입력하거나 인증 링크를 클릭하여 로그인을 완료해 주세요.',
    '',
    `인증코드: ${code}`,
    `인증 링크: ${verifyUrl}`,
    '',
    `※ 본 인증코드와 링크는 ${ttlMinutes}분간 유효하며, 1회 사용 후 즉시 만료됩니다.`,
    '※ 본인이 요청하지 않은 경우 이 메일을 무시해 주세요.'
  ].join('\n');

  const html = `
    <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 14px; color: #0f172a;">
      <div style="font-size: 13px; font-weight: 700; color: #1d4ed8; letter-spacing: 0.02em; margin-bottom: 8px;">
        SUWON UNIVERSITY PETITION
      </div>
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">
        이메일 1회용 인증 안내
      </h2>
      <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #334155;">
        수원대학교 학생 연서명 사이트 접속을 위해 아래 1회용 인증코드를 입력하거나 버튼을 클릭해 주세요.
      </p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <div style="font-size: 12px; color: #64748b; margin-bottom: 6px;">1회용 인증코드 (6자리)</div>
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 0.25em; color: #1e3a8a;">${code}</div>
      </div>
      <div style="text-align: center; margin-bottom: 22px;">
        <a href="${verifyUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 8px;">
          원클릭으로 바로 로그인하기
        </a>
      </div>
      <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #64748b;">
        • 본 인증 메시지는 발급 후 <strong>${ttlMinutes}분</strong>간 유효하며, 1회 인증 완료 시 즉시 폐기됩니다.<br />
        • 본인이 요청하지 않았다면 이 메일을 무시해 주세요.
      </p>
    </div>
  `;

  if (smtpConfigs.length > 0) {
    // 다중 SMTP가 설정된 경우 부하 분산(랜덤 시작) + 실패 시 다음 계정으로 자동 Failover
    const startIdx = Math.floor(Math.random() * smtpConfigs.length);
    const rotated = [
      ...smtpConfigs.slice(startIdx),
      ...smtpConfigs.slice(0, startIdx)
    ];
    // 최근 실패한 계정은 맨 뒤로 보내 다른 계정이 모두 실패했을 때만 시도
    const isSkipped = (cfg) => (skipUntil.get(cfg.label) || 0) > Date.now();
    const ordered = [
      ...rotated.filter((cfg) => !isSkipped(cfg)),
      ...rotated.filter(isSkipped)
    ];

    let lastErr = null;
    for (const cfg of ordered) {
      const startedAt = Date.now();
      try {
        const transporter = nodemailer.createTransport({
          host: cfg.host,
          port: cfg.port,
          secure: cfg.secure,
          auth: { user: cfg.user, pass: cfg.pass },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 15000
        });
        await transporter.sendMail({
          from: cfg.from,
          to,
          subject,
          text,
          html
        });
        skipUntil.delete(cfg.label);
        console.log(`[mailer sent] ${cfg.label} ${Date.now() - startedAt}ms`);
        return { delivered: true, devMode: false, provider: cfg.label };
      } catch (err) {
        lastErr = err;
        skipUntil.set(cfg.label, Date.now() + (isDailyLimitError(err) ? LIMIT_SKIP_MS : ERROR_SKIP_MS));
        console.error(`[mailer failover] ${cfg.label} (${cfg.host}) failed:`, err?.message || err);
      }
    }

    throw lastErr || new Error('모든 SMTP 계정에서 메일 발송에 실패했습니다.');
  }

  // 개발/테스트 모드: 콘솔에 출력
  console.log('\n==================================================');
  console.log('[DEV MAIL] 1회용 이메일 검증 메시지');
  console.log(`수신자: ${to}`);
  console.log(`인증코드: ${code}`);
  console.log(`인증링크: ${verifyUrl}`);
  console.log('==================================================\n');

  return {
    delivered: false,
    devMode: true,
    devCode: code,
    devVerifyUrl: verifyUrl
  };
}
