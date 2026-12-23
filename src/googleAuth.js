import crypto from 'node:crypto';

// DB용 Supabase 클라이언트(service_role)와 로그인 세션이 섞이지 않도록
// supabase-js 대신 Supabase Auth REST API를 직접 호출합니다. (OAuth PKCE)
const REQUEST_TIMEOUT_MS = 10 * 1000;

function getAuthConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !apiKey) {
    const err = new Error(
      'Supabase 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)가 설정되지 않았습니다.'
    );
    err.code = 'SUPABASE_NOT_CONFIGURED';
    throw err;
  }
  return { url, apiKey };
}

export function createGoogleLogin(redirectTo) {
  const { url } = getAuthConfig();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

  const authorizeUrl = new URL(`${url}/auth/v1/authorize`);
  authorizeUrl.search = new URLSearchParams({
    provider: 'google',
    redirect_to: redirectTo,
    code_challenge: challenge,
    code_challenge_method: 's256',
    prompt: 'select_account'
  }).toString();

  return { verifier, authorizeUrl: authorizeUrl.toString() };
}

// 인증 코드를 교환하고, 구글이 확인한 이메일만 반환 (확인할 수 없으면 null)
export async function exchangeGoogleCode(code, verifier) {
  const { url, apiKey } = getAuthConfig();
  const res = await fetch(`${url}/auth/v1/token?grant_type=pkce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: apiKey },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      `구글 로그인 코드 교환 실패 (${res.status}): ${body.msg || body.error_description || body.error_code || ''}`
    );
  }

  const { user } = await res.json();
  const email = String(user?.email || '').trim().toLowerCase();
  const verifiedByGoogle = (user?.identities || []).some(
    (identity) =>
      identity.provider === 'google' &&
      identity.identity_data?.email_verified === true &&
      String(identity.identity_data?.email || '').trim().toLowerCase() === email
  );
  return email && verifiedByGoogle ? email : null;
}
