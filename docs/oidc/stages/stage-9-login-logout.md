# 단계 9 — 로그인/세션 + RP-Initiated Logout 구현 계획

> 설계 결정은 [SPEC.md](../SPEC.md) §2 Phase 2 "2026-12-05 학습자 결정" 과 §5 단계 9 를 따른다.
> 진행 방식: Claude 구현 → Codex 서브에이전트 리뷰 → Claude 메인 리뷰 → 조각마다 멈춰서 학습자 리뷰(SPEC §1).

## Global Constraints

- 계층: `Controller → Service → Reader/Manager → Repository` (SPEC §3)
- 해시: argon2id, Node `argon2` 기본값
- 세션: 서버 세션(B1). 쿠키 `HttpOnly; Secure; SameSite=Lax` 에 랜덤 원문, DB 엔 해시만
- 수명: 7일 미사용 만료(sliding, 연장 UPDATE 는 마지막 연장 후 1일 이상일 때만), `auth_time` 후 30일 절대 상한
- 로그인 실패 메시지: "이메일 또는 비밀번호가 올바르지 않습니다" (이메일 없음·비밀번호 틀림 구분 없음)
- 로그인·가입·로그아웃 POST 는 Origin 검사 (동의 API 와 같게)

## Task 1: DB (migration 0015)

- `user`
  - 추가: `password_hash` (null 허용), `banned_at` (timestamptz, null 허용)
  - 삭제: `role`, `banned`, `ban_reason`, `ban_expires` (코드에서 쓰는 곳 없음)
- 새 테이블 `identity`: `id`, `user_id`(FK cascade), `provider`, `provider_user_id`, UNIQUE(`provider`, `provider_user_id`), timestamps
- 새 테이블 `session`: `id`(나중 id_token `sid`), `token_hash`(UNIQUE), `user_id`(FK cascade), `auth_time`, `expires_at`, `revoked_at`(null 허용), timestamps
- `argon2` 패키지 설치 (`apps/auth`)
- 확인: `pnpm db:generate` 로 0015 생성, dev DB 에 migrate, 기존 e2e 전부 초록, typecheck 통과

## Task 2: 회원가입 + 로그인 API (Nest)

- e2e 먼저: 가입 성공 / 중복 이메일 거절 / 로그인 성공 시 세션 쿠키 / 틀린 비밀번호·없는 이메일 같은 메시지 / Origin 다르면 403 / 밴된 사용자 거절
- 구현: `POST /signup`, `POST /login`, 세션 Manager/Repository

## Task 3: /authorize 를 진짜 세션으로 교체

- `getCurrentUser`: `DEV_LOGIN_USER_ID` 대신 세션 쿠키로 사용자 조회. 7일 미사용 / 30일 상한 / 밴 확인
- 미로그인: `error=login_required` 대신 web `/login?return_to=...` 302 (`return_to` 가 우리 `/authorize` 로 시작하는지 검사). `login_required` 는 `prompt=none` 전용
- `auth_time` = 세션 값
- 기존 e2e 를 로그인 쿠키 사용으로 수정

## Task 5: 이메일 인증 OTP (순서: ③ 다음, ④ 전)

> 결정: SPEC §2 Phase 2 "이메일 인증/OTP — 2026-12-06 학습자 결정"

- DB: 인증 코드 테이블(사용자당 1행: `user_id` UNIQUE FK cascade, `code_hash`, `expires_at`, `attempts`, 하루 발송 카운트 컬럼, timestamps) — migration
- `mailer`: 실패를 삼키지 말고 결과 반환, `OTP_EXPIRES_IN_SECONDS` 600
- 가입(`POST /api/auth/signup`): 계정 생성 + 세션 발급 + OTP 발송, 응답에 발송 결과
- 되찾기: `email_verified=false` 또는 `password_hash` null 인 이메일로 가입 → 409 대신 OTP 발송(세션 없음). 확인 때 새 비밀번호·이름 받아 교체, 세션·refresh token 전부 폐기, 새 세션
- 코드 확인 API: 10분 만료, 5번 틀리면 폐기, 성공 시 `email_verified=true`
- 재전송 API: 60초 쿨다운, IP 분당 5회, 이메일당 하루 5통. 실패 발송은 안 셈
- 로그(SPEC 결정 참조), e2e 먼저
- rp-guide.md 에 `sub` 식별 + `email_verified` 규칙 추가

## Task 4: end_session + web 화면

- discovery 에 `end_session_endpoint`
- `id_token_hint` 검증(만료 허용), `post_logout_redirect_uri` 정확 일치, `state` 전달
- hint 없으면 확인 화면 → POST
- web: `/login`, `/signup`(+ 코드 입력 화면: 확인·나중에 하기·재전송), `/logout`(확인 화면), 미인증 뱃지 + [인증하기]
- 끝나면 단계 9 완료 처리

## 진행 기록

> 순서: ① → ② → ③ → ⑤ → ④ (2026-12-06 변경).
> 리뷰 방식: Claude 구현 → Codex 서브에이전트 리뷰(VS Code 확장의 codex 바이너리, `codex exec -s read-only`) → Claude 메인 리뷰 → 학습자 리뷰.
> 리뷰·판정 기록(ledger): `.superpowers/sdd/stage-9-login-logout/progress.md` (git 무시됨)

| 조각 | 상태 | 메모 |
|---|---|---|
| ① DB | ✅ 2026-12-05 | migration `0015_heavy_blazing_skull.sql`, argon2 설치. 운영 배포 시 마이그레이션과 새 앱을 바로 이어서(옛 앱이 지운 `role` 컬럼 SELECT) |
| ② 가입·로그인 API | ✅ 2026-12-06 | `apps/auth/src/modules/auth/`, `POST /api/auth/signup`(201, 지금은 세션 없음 → ⑤ 에서 세션 발급으로 바뀜), `POST /api/auth/login`(204 + `idp_session` 쿠키). e2e `modules/auth/e2e/auth.e2e.spec.ts` 9개. 보류: lower(email) UNIQUE 인덱스(운영 예전 데이터 충돌 우려) |
| ③ /authorize 세션 | ✅ 2026-12-06 | `SessionManager.authenticate`(CurrentUserReader 삭제), 미로그인 → web `/login?return_to=`, `prompt=none` 지원, `DEV_LOGIN_USER_ID`·`seed-dev-user.ts` 제거, 쿠키 수명 30일(미사용 7일은 DB). 동의 경로 `auth_time` 버그 수정. e2e `oidc/e2e/session.e2e.spec.ts` 16개, helpers 가 실제 사용자로 로그인. 보류: `prompt=login`·`max_age`(SPEC 운영 기능), return_to 주소 검사는 ④ web 에서 |
| ⑤ 이메일 인증 OTP | ✅ 2026-12-06 | migration `0016_clumsy_eddie_brock.sql`(`email_verification`: 사용자당 1행, `purpose` verify/recover, 소비·5회 초과는 행을 안 지우고 `code_hash=null`/`attempts`). API: `POST /api/auth/signup`(새 계정 → 세션+OTP, 미인증·비밀번호 없는 계정 → 되찾기 OTP만, 응답 `{status, emailSent}`), `POST /api/auth/email-verification/send`·`confirm`(세션 필요), `POST /api/auth/recovery/confirm`. 발송은 원자적 claim → 메일 → 실패 시 release. 가입·재전송은 IP 버킷 공유(`@ThrottleBucket('otp-send')`). 로그인은 user 행 `FOR SHARE` 로 동시 되찾기와 직렬화. 되찾기 때 미사용 authorization code 도 삭제. e2e `modules/auth/e2e/email-verification.e2e.spec.ts` 17개. rp-guide 에 `sub`·`email_verified` 규칙. 보류: refresh rotation·/authorize code 발급과 되찾기의 동시 경합, 되찾기 코드 시도횟수·하루 발송 소진 DoS (SPEC 운영 기능) |
| ④ logout + web 화면 | 마지막 | |

전체 테스트 103개 통과(2026-12-06, ⑤ 후).
