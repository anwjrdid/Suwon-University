import { createClient } from '@supabase/supabase-js';

let cachedClient = null;

export function getStorageBucket() {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'certificates').trim();
}

export function getSupabase() {
  if (cachedClient) return cachedClient;

  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceRoleKey) {
    const err = new Error(
      'Supabase 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)가 설정되지 않았습니다.'
    );
    err.code = 'SUPABASE_NOT_CONFIGURED';
    throw err;
  }

  cachedClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });

  return cachedClient;
}
