-- ============================================================================
-- 수원대학교(@suwon.ac.kr) 연서명 사이트 Supabase 초기 스키마
-- Supabase Dashboard -> SQL Editor 에 붙여넣고 Run 하세요.
-- ============================================================================

-- 1. 1회용 학교 이메일 인증 테이블
CREATE TABLE IF NOT EXISTS public.email_verifications (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_email
  ON public.email_verifications (email, created_at DESC);

-- 2. 인증된 사용자 로그인 세션 테이블
CREATE TABLE IF NOT EXISTS public.sessions (
  id BIGSERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_email
  ON public.sessions (email);

-- 3. 관리자 로그인 세션 테이블
CREATE TABLE IF NOT EXISTS public.admin_sessions (
  id BIGSERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. 연서명 제출 내역 테이블 (학교 이메일당 1회 제출)
CREATE TABLE IF NOT EXISTS public.petitions (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  college TEXT NOT NULL,
  certificate_path TEXT NOT NULL,
  certificate_original_name TEXT NOT NULL,
  certificate_mime TEXT NOT NULL,
  certificate_size BIGINT NOT NULL,
  signature_path TEXT,
  signature_original_name TEXT,
  signature_mime TEXT,
  signature_size BIGINT,
  petition_agreement_text TEXT NOT NULL,
  petition_agreed BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_agreed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_petitions_created_at
  ON public.petitions (created_at DESC);

-- 학번당 1회 제출 (대소문자 구분 없음)
-- 기존 운영 DB에는 add_student_id_unique.sql 로 중복을 먼저 확인한 뒤 적용하세요.
CREATE UNIQUE INDEX IF NOT EXISTS idx_petitions_student_id_unique
  ON public.petitions (lower(student_id));

-- 5. RLS (Row Level Security) 활성화
-- 별도의 anon/authenticated 정책을 두지 않아 클라이언트 직접 접근을 차단하고,
-- Vercel 서버(service_role 키)를 통해서만 안전하게 읽고 쓸 수 있도록 합니다.
ALTER TABLE public.email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.petitions ENABLE ROW LEVEL SECURITY;

-- 6. 재학증명서 저장용 비공개 Storage 버킷 생성
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'certificates',
  'certificates',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
