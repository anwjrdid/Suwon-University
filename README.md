# 수원대학교(@suwon.ac.kr) 이메일 인증 연서명 사이트 (Vercel + Supabase)

`@suwon.ac.kr` 학교 이메일로 1회용 인증 메시지(6자리 인증코드 + 원클릭 인증 링크)를 받아 로그인한 재학생만 입장하여 연서명을 제출할 수 있는 웹 애플리케이션입니다.

- **배포**: Vercel (Serverless Functions + 정적 호스팅)
- **데이터베이스 & 파일 저장소**: Supabase PostgreSQL + Supabase Storage (`certificates` 비공개 버킷)

---

## 1. Supabase 설정

1. [Supabase](https://supabase.com)에서 새 프로젝트를 생성합니다.
2. **SQL Editor** 메뉴로 이동해 `supabase/schema.sql` 파일 내용을 그대로 붙여넣고 **Run**을 실행합니다.
   - `email_verifications`, `sessions`, `admin_sessions`, `petitions` 테이블 생성
   - RLS(Row Level Security) 활성화 (외부 직접 접근 차단, 서버 `service_role` 키만 접근)
   - `certificates` 비공개 Storage 버킷 생성 (PDF/JPG/PNG/WEBP, 최대 10MB)
3. **Project Settings → API**에서 아래 2개 값을 복사해 둡니다:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY` (절대 프론트엔드나 Git에 노출하지 마세요)

---

## 2. 로컬 실행 방법

1. `.env.example`을 참고해 `.env` 파일에 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` 등을 입력합니다.
2. 의존성 설치 후 서버 실행:
   ```bash
   npm install
   npm start
   ```
3. 브라우저에서 `http://localhost:3000` 접속 (관리자 페이지: `http://localhost:3000/admin`)

---

## 3. Vercel 배포 방법

1. 이 폴더를 GitHub 저장소에 올린 뒤 [Vercel](https://vercel.com)에서 **Import Project** 합니다. (또는 `npx vercel` CLI로 바로 배포)
2. Vercel 프로젝트의 **Settings → Environment Variables**에 아래 환경변수를 등록합니다:
   - `SUPABASE_URL`: Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY`: Supabase `service_role` 키
   - `SUPABASE_STORAGE_BUCKET`: `certificates`
   - `APP_BASE_URL`: 배포된 Vercel 주소 (예: `https://your-site.vercel.app`)
   - `ALLOWED_EMAIL_DOMAIN`: `suwon.ac.kr`
   - `ADMIN_PASSWORD`: 관리자 페이지(`/admin`) 로그인 비밀번호
   - `MAIL_MODE`: `smtp` (실제 메일 발송)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: 메일 발송용 SMTP 정보 (예: Gmail 앱 비밀번호, Resend SMTP 등)
3. **Deploy** 완료 후 접속해 테스트합니다.

---

## 구글 로그인 설정

이메일 로그인과 함께 구글 로그인을 지원합니다. 추가 환경변수는 없습니다.

1. Google Cloud OAuth 클라이언트의 리디렉션 URI: `https://<프로젝트ID>.supabase.co/auth/v1/callback`
2. Supabase **Authentication → Providers → Google**: 활성화 후 Client ID와 Secret 입력
3. Supabase **Authentication → URL Configuration → Redirect URLs**: `<사이트 주소>/api/auth/google/callback` (로컬은 `http://localhost:3000/api/auth/google/callback`)
4. 기존 운영 DB에는 `supabase/add_student_id_unique.sql`을 단계별로 실행

구글 로그인 사용자는 Supabase **Authentication → Users**에도 저장되므로, 개인정보 파기 시 함께 삭제해야 합니다.

---

## 4. 연서명 문구·목록 커스터마이징

연서명 제목, 취지문, 동의 조항, 목표 인원, 단과대학 목록, 개인정보 수집·이용 안내 문구는 `config/petition.js`에서 수정할 수 있습니다.
