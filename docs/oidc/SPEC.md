# OIDC 직접 구현 학습 스펙

> better-auth 의 OIDC 제공자 기능을 걷어내고 IdP/RP 를 **직접** 구현하며 OIDC 를 배운다.
> 이 문서는 학습 진행 상태의 단일 기준(source of truth)이다. 새 세션은 이 문서부터 읽는다.

## 1. 학습자 & 멘토링 규칙

- 학습자: OIDC 완전 초보. JWT 개념은 앎.
- 멘토(Claude) 역할: **구현자 + 토론 상대** (2026-12-05 변경. 그 전엔 "학습자가 직접 구현, 멘토는 길잡이")
  태스크마다 아래 순서로 진행한다:
  1. **설계 먼저(학습자, 말로)**: 구현 전에 학습자가 검증 순서·실패 응답을 2~3줄로 말한다. 코드는 안 씀
  2. **구현(멘토)**: 학습자 설계대로 구현 + e2e 통과. 설계와 다르게 짠 곳은 이유를 표시
  3. **리뷰(학습자, 해설 없이 먼저)**: 멘토는 해설을 붙이기 전에 diff 를 먼저 보여주고, 학습자가 지적·질문한다
  4. **의견 싸움(근거로)**: 책/RFC 근거로 토론. 멘토는 맞다고 판단하면 쉽게 물러서지 않는다.
     학습자는 멘토가 너무 빨리 수긍하면 "근거가 뭐야?"로 더 밀어붙인다
  5. **마무리 응용 질문**: 공격 시나리오 / "이게 없으면?" 1~2개 → §9 오답 노트에 기록 (백지 회상 능력 유지용)
- 단계 시작 전 확인 질문으로 이해도 점검 → 설명 깊이 조절
- 진행할 때마다 §7 진행 상태, §8 학습 로그, §9 오답 노트를 갱신한다
- 학습자가 "다음 뭐 해야 돼"라고 물으면 §7 진행 상태와 해당 stage 문서의 "다음 작업"을 읽고, 할 일을 짧은 번호 목록으로 알려준다
- **구현 단계(1~)의 과제·체크리스트·코드 리뷰 기록은 `docs/oidc/stages/stage-N-*.md` 에 단계별로 따로 둔다.**
  이 문서(SPEC)에는 로드맵, 진행 상태, 학습 로그, 오답 노트만 남긴다
- **복습 규칙**: 학습자가 "단계 N 복습하자"라고 하면 §9 에서 그 단계의 미해결(❌/△) 항목을 찾아
  **같은 질문을 반복하지 말고 응용 질문**(상황 바꾸기, 공격 시나리오, "이게 없으면 무슨 일이?" 등)으로 다시 낸다.
  맞히면 해당 항목에 복습 날짜와 ✅ 를 기록, 또 틀리면 날짜와 함께 ❌ 를 추가한다

## 2. 범위

### Phase 1 — OIDC 제공자 직접 구현 (현재 목표)
- OIDC 엔드포인트·토큰 발급·검증은 전부 직접 구현
- ~~회원 기능은 better-auth 유지~~ → **2026-10-19 better-auth 전부 제거** (서버·web·DB 테이블). DB 에는 `user` 테이블만 남김
- ⚠️ 단계 4(/authorize)는 "로그인한 사용자"가 필요하다 → ~~단계 4 전에 최소 로그인/세션을 당겨서 만든다~~ **2026-10-20 학습자 결정: 당겨오지 않음.** 로그인/세션은 Phase 2 에서. 단계 4 ③ 에서 **env `DEV_LOGIN_USER_ID` 로 개발용 사용자를 "로그인한 사람"으로 대신**(2026-10-26 결정, 없으면 미로그인 → 운영 사고 방지·테스트 용이). Phase 2 에서 그 함수 안만 진짜 세션으로 교체
  - **2026-12-05 학습자 결정 변경: 로그인/세션을 단계 9(logout) 와 같이 지금 구현.** logout 이 지울 IdP 세션 쿠키가 있어야 해서. 방식은 아래 Phase 2 의 기존 결정(JWT 쿠키, 화면은 `apps/auth/web`) 그대로

### Phase 2 — 회원/세션까지 직접 구현
- 비밀번호 해싱, 세션 쿠키, 이메일 인증, 재설정 등 직접 구현
  - ~~2026-11-24 학습자 결정: IdP 로그인 상태는 **JWT 를 쿠키에 담는 방식** (아몬드영과 같게).~~ → 2026-12-05 서버 세션(B1)으로 변경(아래). 테스트는 그 쿠키를 `.set('Cookie', ...)` 로 실어 보내면 됨
- **better-auth 제거로 같이 사라져서 다시 만들어야 하는 것**:
  - [ ] 로그인/세션 (~~단계 4 선행 조건~~ 2026-10-20 Phase 2 로 유지). 기존 비밀번호 해시(`account` 테이블)는 버림 → 회원 다시 가입
    - 세션이 생기면 바꿀 곳 3개: `CurrentUserReader.getCurrentUser` 안, `/authorize` 미로그인 처리(지금 임시 `error=login_required` 302 → 로그인 화면 redirect 후 4번 복귀. `login_required` 는 `prompt=none` 전용으로 남김), `/authorize` 의 `authTime`(지금 임시 `new Date()` → 세션의 로그인 시각)
    - 로그인 흐름은 `apps/auth/web` 에 만든다 (2026-10-31 방향). `/authorize` 와 code 발급은 Nest 에 그대로 둔다:
      Nest `/authorize`(미로그인) → web 로그인 화면 → 로그인 성공·세션 쿠키 → Nest `/authorize` 복귀 → Manager 로 code 발급 → RP 로 302.
      내부 발급 API(`issue-code`)는 만들지 않으므로 code 발급에는 `@Body()` DTO 가 필요 없고, DTO 는 로그인 요청(이메일·비밀번호)에 쓴다
  - 2026-12-05 학습자 결정 (로그인 설계):
    - 로그인 수단 저장은 **나눔(B2, Keycloak·Supabase 방식)**: 비밀번호 = `user.password_hash` 컬럼(소셜 전용 가입자는 null. OTP·패스키가 늘면 `credential` 테이블로 옮기거나 별도 테이블 추가 — 접근을 Reader/Repository 한 곳으로 모아 둘 것), 소셜 연결 = `identity` 테이블(`user_id` FK cascade, `provider`, `provider_user_id`, UNIQUE(provider, provider_user_id)) — **identity brokering(카카오 등은 RP 가 아니라 IdP 에 붙임) 대비로 지금 같이 생성**
    - 해시 = **argon2id**(OWASP 1순위, PHC 2015 우승, RFC 9106). bcrypt 는 OWASP 가 "레거시용"으로 분류 + 72바이트 잘림. client_secret(랜덤 32바이트)과 달리 사람 비밀번호는 엔트로피가 낮아 GPU 대입이 실제 위협 → memory-hard 가 의미 있음. 파라미터는 **Node `argon2` 기본값(64MiB·t=3·p=4, RFC 9106 2순위)** — 국룰(라이브러리 기본값). OWASP 최소는 19MiB·t=2·p=1. Node 는 libuv 스레드풀(기본 4)에서 해시 → 몰리면 메모리 대신 대기열이 길어짐(같은 풀을 fs·crypto·dns 도 씀). 해시 문자열에 파라미터가 들어가므로 나중에 바꾸고 로그인 때 재해시 가능. Docker 네이티브 빌드 확인 필요
  - 2026-12-05 학습자 결정 변경: IdP 세션 = **서버 세션(B1)** (2026-11-24 "JWT 를 쿠키에" 대체). 쿠키 `HttpOnly; Secure; SameSite=Lax` 에 랜덤 원문, DB `session` 테이블(`id`=나중 id_token `sid`, `token_hash`, `user_id`, `auth_time`, `expires_at`, `revoked_at`)엔 해시만. `/authorize` 는 쿠키 → 해시 → 행 조회 → user 조회(없음·밴이면 미로그인). `end_session`·밴 = 행 폐기 → **즉시** 끊김. 로그인 성공 때마다 **새 행·새 쿠키**(세션 고정 방지), 매 사용 rotation 은 없음(쿠키는 IdP 도메인·HttpOnly 라 노출 경로 적음)
    - 토론: 처음 A(JWT 만) → B2(짧은 JWT + refresh, 아몬드영 auth-web 형, 학습자에게 익숙) 고민 → B1. 근거: IdP 세션은 RP 로그인 때만 확인(하루 몇 번)이라 JWT 로 아낄 DB 조회가 작고, `/authorize` 는 이미 client·user·동의 조회 + code INSERT 를 함. 몰릴 때 병목은 세션 조회가 아니라 argon2. RP 세션은 요청이 많으니 access/refresh 가 맞음(RP 레포 몫). better-auth 도 B1(`session` 테이블, 단 토큰 원문 저장·`auth_time` 없음) + 옵션 cookieCache(짧은 서명 쿠키로 DB 조회 생략) — 부하가 문제되면 B2 로 갈아엎지 말고 이 캐시만 얹기
    - 범위: **회원가입까지 이번에**(이메일 인증은 제외, Phase 2 의 이메일 인증/OTP 항목으로). `user` 테이블 정리(admin 플러그인 잔재)도 이번에
    - 로그인 API: 화면은 web, 비밀번호 확인·세션 발급은 Nest `POST /login`. **Origin 검사**(login CSRF — 공격자 계정으로 로그인시키기 방지, 동의 API 와 같게). 실패는 이메일 없음·비밀번호 틀림 구분 없이 **"이메일 또는 비밀번호가 올바르지 않습니다"**(가입 여부 노출 방지)
    - end_session hint 없음: web 확인 화면("로그아웃할까요?") → POST(Origin 검사) → 세션 폐기 → IdP 완료 화면. 이때 `post_logout_redirect_uri` 는 무시(client 를 모르니 비교 불가, 9-5·9-6). hint 유효하면 확인 없이 폐기 후 RP 로 302
    - 로그인 후 복귀(L-5): **`return_to` 에 원래 `/authorize` URL**, 서명 없음. 단 `return_to` 가 우리 `/authorize` 주소로 시작하는지 검사(오픈 리다이렉트 방지). `/authorize` 가 모든 값을 다시 검증하는 관문이라 서명 불필요 — 동의 API 는 받은 값으로 바로 저장·발급해서 서명이 필요했던 것과 다름. 국룰: 일반 웹앱 `callbackUrl`+주소 검사 / IdP 제품(Keycloak·node-oidc-provider)은 서버 저장 번호표(편의 목적)
    - **수명(L-4): 안 쓰면 7일 뒤 만료(쓰면 연장, sliding), 써도 로그인(`auth_time`) 후 30일 지나면 만료(절대 상한).** 연장 UPDATE 는 마지막 연장 후 하루 이상 지났을 때만(better-auth `updateAge` 와 같음)
  - [ ] 로그인 rate limit — 2026-12-05 보류(학습자: 아직 필요 없음). 알려진 빈틈: 비밀번호 대입·argon2 를 이용한 DoS. 할 때: IP 별(`@nestjs/throttler`, 예 1분 10번) + 계정별 실패 카운트(실패만 세고 성공 시 초기화, 영구 잠금 대신 지연·CAPTCHA). 아몬드영도 signin 엔 없음(인증번호 발송에만 ThrottlerGuard)
  - [ ] `user` 테이블 재설계 — 로그인 만들 때 같이 (비밀번호 해시 컬럼 추가, admin 플러그인 잔재 `role`/`banned`/`ban_reason`/`ban_expires` 정리). 단계 3 은 user 를 안 쓰므로 그 전엔 손대지 않음
  - [ ] 전역 인증 가드 + `@AllowAnonymous()` (짝으로 같이). **지금은 가드가 없어서 모든 API 가 공개**
  - [ ] web 화면: 로그인·회원가입·비밀번호 재설정·계정·동의 (git 히스토리 `9fd9858` 에 이전 UI 있음)
  - [ ] 아바타 업로드 컨트롤러 (`AvatarsService` 는 남겨둠, 세션 생기면 컨트롤러만 복원)
  - [ ] 이메일 인증/OTP (`lib/mailer.ts`, `packages/email` 은 남겨둠)
    - 2026-12-06 학습자 결정 (그릴미, 단계 9 조각 ⑤ 로 구현 — 순서 ①②③⑤④):
      - 수단 = **OTP 6자리**(링크 아님). IdP 는 가입이 RP → `/authorize` 흐름 안에서 일어나서, 링크는 새 탭·다른 기기에서 열려 `return_to` 흐름이 끊김. 넷플릭스는 링크+나중 인증(soft)이지만 결제가 진짜 관문이고 신원을 RP 에 안 넘겨서 사정이 다름
      - 게이트 = **(b) 약하게**: 미인증도 로그인·`/authorize` 허용, RP 에 `email_verified: false` 로 알림 + web 에 "미인증" 뱃지. 이유: 사용자가 없어 마찰 최소화, 커지면 (a)(인증 전 세션 없음)로 리팩토링(`/authorize` 분기 하나). 조건: **RP 는 `sub` 로 식별, `email_verified: false` 면 이메일로 계정 연결·결제 등 민감 기능 금지** → rp-guide.md 에 규칙 추가 (OIDC Core §5.7). id_token·userinfo 는 이미 `user.emailVerified` 를 실음
      - 선점 되찾기 = **허용**: `email_verified=false` 또는 `password_hash` 없음(better-auth 예전 계정)인 이메일로 가입 시도 → 409 대신 OTP 발송 → 맞히면 **같은 `sub` 유지**, 비밀번호·이름 교체, `email_verified=true`, 그 사용자의 **세션·refresh token 전부 폐기**, 새 세션 발급. consent 는 유지. 되찾기는 코드 맞히기 전 세션 없음([나중에 하기] 없음). 인증된 계정은 409 그대로
      - 저장 = 새 테이블(사용자당 1행, 재전송 시 덮어씀): `code_hash`(sha256 — 진짜 방어는 만료·시도 제한이라 HMAC 은 과함), `expires_at` 10분, `attempts` 5번 틀리면 폐기, 하루 발송 횟수 컬럼. 생성은 `crypto.randomInt`(Math.random 금지). mailer 의 `OTP_EXPIRES_IN_SECONDS = 20`(테스트값) → 600
      - 가입 직후: 계정 생성 + **세션 발급** + OTP 발송 → 코드 입력 화면([확인] / [나중에 하기] / [재전송]) → `return_to`. 나중 인증은 web 계정 화면의 [인증하기]
      - 남용 방지 3겹: 이메일당 재전송 쿨다운 60초(서버 검사, web `use-cooldown.ts`), 발송 API IP 별 분당 5회(`@Throttle`), 이메일당 하루 5통(나중에 완화 가능). 분산 공격은 사용자 생기면 Turnstile
      - 발송 실패: 가입은 성공, 응답에 발송 결과 → "발송 실패, 재전송" 표시. `mailer` 가 실패를 삼키지 말고 결과 반환. 실패는 쿨다운·하루 상한에 안 셈
      - 로그: 발송 성공/실패(user id, 마스킹 이메일, Resend 에러 코드), 확인 실패 이유(틀림·만료·5회 초과, 응답은 하나로), 되찾기 성공은 warn(폐기 개수 포함), 제한 걸림. 원문 코드는 운영 로그 금지
      - 발신: `EMAIL_FROM=NookBox <no-reply@nook-box.com>`, Resend 도메인 인증 완료(학습자 확인). 템플릿 미리보기 URL 의 `nookbox.dev` 는 예시값 → `nook-box.com` 으로 정리
  - [ ] RP 등록 스크립트 (`seed-oauth-client.ts` 삭제됨 → 단계 4 의 `oidc_client` 로 대체)
- **OIDC 운영 기능** (Phase 1 로 id_token 을 실제 발급해 본 뒤):
  - [ ] `POST /revoke` (RFC 7009) + discovery `revocation_endpoint` — RP 가 자기 refresh token 을 폐기하는 문. 2026-12-05 보류: 계획된 RP(shop·다이어리)가 IdP 토큰을 안 들면 불필요. RP 가 IdP refresh token 을 들게 되면(IdP 토큰으로 API 호출, 또는 갱신 때 IdP 에 밴 여부 확인) 구현
  - [ ] `prompt=login`·`max_age` (OIDC Core §15.1 OP 필수 구현) — 2026-12-06 Codex 리뷰(단계 9 조각 ③)에서 지적, 보류. 지금은 무시됨(`max_age` 는 DTO whitelist 로 버려짐). 그냥 로그인 화면으로 보내면 복귀한 `return_to` 에도 `prompt=login` 이 남아 **무한 루프** → "이 요청 이후에 로그인했나" 판단 장치 필요(예: 로그인 화면이 `return_to` 에서 prompt 를 빼고 돌려보내기, 또는 요청 시각 vs `auth_time` 비교). `max_age` 는 `auth_time + max_age < 지금` 이면 재로그인, id_token 에 `auth_time` 필수. 학습자와 설계 후 구현. `prompt=none`(login_required·consent_required·다른 값과 같이 오면 invalid_request)은 조각 ③ 에서 구현
  - [ ] 되찾기 vs 동시 토큰 발급 경합 — 2026-12-06 Codex 리뷰(단계 9 조각 ⑤)에서 지적, 보류. 로그인은 user 행 `FOR SHARE` 로 막았지만, refresh rotation(사용 처리 ~ 새 토큰 INSERT 사이)·`/authorize` code 발급(세션 확인 ~ INSERT 사이)에 되찾기가 끼면 선점자 토큰 1개가 살아남을 수 있음(ms 단위 창). 동의 철회와 refresh 사이에도 같은 부류. 할 때: 사용자별 auth version(되찾기·밴 때 +1, 발급·rotation 이 같은 버전일 때만 INSERT)
  - [ ] 되찾기 남용(DoS) — 2026-12-06 보류. 아무나 `/recovery/confirm` 으로 남의 되찾기 코드 시도횟수 5번을 태우거나, 선점자가 재전송으로 그 이메일의 하루 5통을 써 버릴 수 있음(탈취는 아님, 진짜 주인이 하루 못 되찾음). 할 때: confirm IP throttle, Turnstile, 되찾기 발송은 하루 상한 따로
  - [ ] 서명키 교체(rotation) — 새 키 비활성 추가 → RP 캐시 갱신 대기 → 활성 전환 → 옛 키는 토큰 만료 후 삭제. 준비된 것: /jwks 가 옛 키 포함, `active` 기본값 false (2026-10-20 단계 3)

### 범위 밖 (YAGNI)
- Implicit / Hybrid flow (보안상 비권장, 학습 가치 낮음)
- Dynamic Client Registration
- Front-channel / Back-channel logout (필요해지면 추가 — 2026-12-05: IdP 통밴을 RP 세션에 즉시 반영해야 할 때의 해법으로 지정)
- `private_key_jwt` client 인증 (`client_secret_basic` 만)

## 3. 기술 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| JWT 서명/검증 | `jose` (이미 설치됨) | 암호 원시연산 직접 구현은 학습 목표 아님 + 사고 위험 |
| 서명 알고리즘 | RS256 | OIDC 필수 지원 알고리즘 |
| Flow | Authorization Code + PKCE(S256) | 현재 권장 표준 |
| Client 인증 | `client_secret_basic` | 가장 단순한 표준 방식 |
| IdP 서버 | `apps/auth` (NestJS) | 기존 구조 |
| 로그인/동의 UI | `apps/auth/web` (Next.js) | 기존 구조 |
| 계층 구조 | **아몬드영과 같게** `Controller → Service → Reader/Manager → Repository`. Service 는 흐름만(메서드당 2~3줄), Reader 는 조회, Manager 는 검증·판단·DB 쓰기, Repository 는 도메인당 1개로 DB 쿼리 전부 | 2026-11-04 학습자 결정(이전: Reader 조회 / Manager CUD 가 DB 직접 호출, Service 가 판단). 차이 하나: 아몬드영은 실패를 throw → 전역 필터지만, OIDC 엔드포인트는 스펙 에러 모양(302 `error=` / `{ error }`) 때문에 Manager 가 **이유 문자열을 돌려주고** 컨트롤러가 응답 모양을 정한다 |
| RP | **이 레포에서 만들지 않음** (테스트 RP 포함). 실제 RP 는 별도 레포 → [rp-guide.md](rp-guide.md) | IdP 에만 집중 (2026-10-15 결정) |
| IdP 테스트 방법 | 브라우저 주소창 + `curl` 로 직접 요청 | |
| issuer (직접 구현) | `http://localhost:3011/api/oidc` | better-auth 제거 후에도 유지 |
| DB | Postgres + Drizzle | 기존 구조 |
| 브랜치 | `feature/oidc` 에서 학습용 브랜치 분기 | |

## 4. 핵심 흐름 (Authorization Code + PKCE)

```
브라우저 → RP:   "로그인" 클릭
RP:              state, nonce, code_verifier 생성 → 쿠키에 저장
RP → 브라우저:   302 → IdP/authorize?response_type=code&client_id&redirect_uri
                        &scope=openid profile email&state&nonce
                        &code_challenge&code_challenge_method=S256
브라우저 → IdP:  /authorize — 미로그인 → 로그인 화면 → 다시 /authorize
                            — 미동의 → 동의 화면 → 다시 /authorize
IdP → 브라우저:  302 → RP/callback?code&state
RP:              state 일치 확인
RP → IdP:        POST /token (code, redirect_uri, code_verifier, Basic 인증)   ← 서버 간 통신
IdP → RP:        { id_token, access_token, refresh_token?, expires_in, token_type }
RP:              id_token 검증(JWKS) → nonce 확인 → sub 로 RP 자체 세션 생성
```

## 5. 단계별 요구사항 (Phase 1)

각 단계의 **완료 조건** 체크리스트를 모두 만족해야 다음 단계로 간다.

### 단계 0 — 흐름 이해 (코드 없음)
확인 질문:
1. 토큰을 브라우저에 바로 주지 않고 code 를 거치는 이유는?
2. `state` 는 무엇을 막는가?
3. ID Token 과 Access Token 의 용도 차이는? (누가 읽고, 누구에게 보내는가)
4. RP 는 id_token 서명을 무엇으로 검증하며, 그 키는 어디서 얻는가?

### 단계 1 — (범위 밖) RP
- 이 레포에서는 하지 않는다 → [rp-guide.md](rp-guide.md)

### 단계 2 — Discovery `GET /.well-known/openid-configuration`
- [ ] `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`
- [ ] `response_types_supported`, `subject_types_supported`, `id_token_signing_alg_values_supported`
- [ ] `scopes_supported`, `code_challenge_methods_supported`, `token_endpoint_auth_methods_supported`
- [ ] `issuer` 값은 이후 발급하는 모든 토큰의 `iss` 와 **정확히** 일치
- [ ] `curl` 로 받아서 각 주소가 실제로 열리는지 확인
- 스펙: OIDC Discovery 1.0 §3, §4

### 단계 3 — 서명키 & `GET /jwks`
- [x] RS256 키쌍 생성·저장 (개인키는 절대 응답에 포함 금지, DB 저장 시 암호화 고려)
- [x] JWKS 응답: 공개키만, 각 키에 `kid`, `kty`, `alg`, `use: "sig"`
- [x] 키 교체(rotation) 시 이전 공개키를 잠시 함께 노출해야 하는 이유 설명 가능
- 스펙: RFC 7517

### 단계 4 — `GET /authorize`
- [ ] `client_id` 존재 확인
- [ ] `redirect_uri` 가 등록값과 **정확히 일치** (부분 일치·prefix 금지)
- [ ] client_id/redirect_uri 가 틀리면 **redirect 하지 말고** 에러 화면 (open redirect 방지)
- [ ] 그 외 에러는 `redirect_uri?error=...&state=...` 로 돌려줌
- [ ] `response_type=code`, `scope` 에 `openid` 포함 확인
- [ ] PKCE: `code_challenge` 필수, method `S256` 만 허용
- [ ] 미로그인 → 로그인 화면으로 보내고, 로그인 후 원래 요청으로 복귀
- [ ] code 발급: 충분히 긴 랜덤, **1회용**, 짧은 만료(≤ 10분, 5분으로 결정)
- [ ] code 에 묶어 저장: client_id, redirect_uri, user_id, scope, nonce, code_challenge, auth_time
- 스펙: RFC 6749 §4.1.1–4.1.2, OIDC Core §3.1.2

### 단계 5 — `POST /token` (grant_type=authorization_code)
- [ ] Client 인증 (`Authorization: Basic`), secret 은 해시 저장·상수시간 비교
- [ ] code 존재·미사용·미만료·**발급받은 client 와 동일** 확인
- [ ] `redirect_uri` 가 authorize 때 값과 동일
- [ ] PKCE: `BASE64URL(SHA256(code_verifier)) == code_challenge`
- [ ] code 즉시 소진. 이미 쓴 code 재사용 시 그 code 로 발급한 토큰 폐기 고려
- [ ] ID Token claims: `iss`, `sub`, `aud`(=client_id), `exp`, `iat`, `auth_time`, `nonce`(요청 시)
- [ ] scope 에 따라 `email`, `email_verified`, `name`, `picture` 등 포함
- [ ] 응답 헤더 `Cache-Control: no-store`
- [ ] 발급된 id_token 을 jwt.io 등으로 열어 claim 확인 (RP 쪽 검증은 rp-guide.md)
- 스펙: OIDC Core §3.1.3, RFC 6749 §4.1.3, RFC 7636 §4.6

### 단계 6 — PKCE 점검
- [ ] PKCE 없이/틀린 verifier 로 요청 시 거부되는 것을 직접 확인
- [ ] PKCE 가 막는 공격(code 가로채기) 설명 가능
- 스펙: RFC 7636

### 단계 7 — `GET /userinfo`
- [x] `Authorization: Bearer <access_token>` 검증 (서명·만료·`aud`/issuer)
- [x] 토큰의 scope 에 따라 claim 반환, `sub` 는 id_token 과 동일
- 스펙: OIDC Core §5.3

### 단계 8 — 동의(consent)
- [x] 처음 접근하는 client + scope 조합이면 동의 화면 (서버 쪽, e2e 1·5)
- [x] 동의 저장 → 다음엔 생략. 더 넓은 scope 요청 시 다시 동의 (e2e 4·5)
- [x] 동의 화면 UI (web `/consent`, 2026-11-23)
- [x] 동의 철회 서버 API `DELETE /api/oidc/consents/:clientId` (e2e 11~13, 2026-11-24). 계정 화면 버튼은 Phase 2

### 단계 9 — Refresh token & 로그아웃
- [x] `offline_access` scope 일 때만 refresh token 발급 (e2e refresh 1·2, 2026-11-26)
- [x] `grant_type=refresh_token`: rotation (쓸 때마다 새로 발급, 옛 것 폐기), 재사용 감지 시 계열 전체 폐기 (e2e refresh 3~7, 2026-12-05)
- [ ] RP-Initiated Logout (`end_session_endpoint`, `id_token_hint`, `post_logout_redirect_uri` 등록값 일치)
  - 2026-12-05 결정: 만료된 `id_token_hint` 도 서명만 맞으면 수락(9-7). 로그아웃은 **IdP 세션만 종료, refresh token 은 폐기 안 함**(9-8, 스펙·업계 표준). hint 없으면 확인 화면(9-6). `state` 그대로 돌려줌
  - 세션 쿠키가 있어야 의미가 있으므로 **로그인 + 세션을 이번에 같이 구현**(아래 §2 결정 변경)
- 스펙: RFC 6749 §6, RFC 9700(OAuth 2.0 Security BCP), OIDC RP-Initiated Logout 1.0

### 단계 10 — better-auth 제거 ✅ (2026-10-19 앞당겨 완료)
- [x] better-auth 전부 제거, 마이그레이션 `0006_remove_better_auth.sql` (user 외 테이블 DROP)
- [ ] web 의 consent/services 화면을 새 API 로 연결 → Phase 2 목록으로 이동

## 6. 데이터 모델 (초안 — 단계 진행하며 학습자가 확정)

| 테이블 | 핵심 컬럼 | 도입 단계 |
|---|---|---|
| `jwks` | kid, public_jwk, private_jwk(암호화), created_at, active | 3 |
| `oidc_clients` | client_id, client_secret_hash, redirect_uris[], post_logout_redirect_uris[], name | 4 |
| `oidc_authorization_code` | code_hash, client_id, user_id, redirect_uri, scope, nonce, code_challenge, expires_at, used_at | 4 |
| `oidc_consent` | user_id, client_id, scopes[], created_at | 8 |
| `oidc_refresh_token` | token_hash, family_id, client_id, user_id, scope, expires_at, revoked_at | 9 |

better-auth 테이블은 2026-10-19 에 `user` 만 남기고 제거.

## 7. 진행 상태

- 현재 단계: **단계 9 refresh/logout — 진행 중** (2026-12-05: 발급·rotation·재사용 감지 완료. 2026-12-06: 로그인/세션 조각 ①②③ 완료, ⑤ 이메일 인증 OTP 완료, 다음 ④ logout + web. 진행표는 [stages/stage-9-login-logout.md](stages/stage-9-login-logout.md) "진행 기록") (단계 8 은 2026-11-24 완료) (로그인/세션은 당겨오지 않음, 2026-10-20 결정)
- 학습 브랜치: `feature/oidc` (별도 브랜치 없이 진행)

| 단계 | 상태 |
|---|---|
| 0 흐름 이해 | ✅ (약점 복습 계속: 세션 쿠키 내용, 상황 문제 끝까지 답하기, 비교 주체) |
| 1 RP | ⏭ 범위 밖 (이 레포는 IdP 만) |
| 2 Discovery | ✅ → [stages/stage-2-discovery.md](stages/stage-2-discovery.md) |
| 3 JWKS | ✅ 완료 (2026-10-20) → [stages/stage-3-jwks.md](stages/stage-3-jwks.md) |
| 4 authorize | ✅ 완료 (2026-10-31) → [stages/stage-4-authorize.md](stages/stage-4-authorize.md) |
| 5 token | ✅ 완료 (2026-11-12, e2e 7개) → [stages/stage-5-token.md](stages/stage-5-token.md) |
| 6 PKCE | ✅ 완료 (2026-11-14, e2e 8·9 + 확인 질문 6-1·6-2) |
| 7 userinfo | ✅ 완료 (2026-11-21, e2e 10~18) → [stages/stage-7-userinfo.md](stages/stage-7-userinfo.md) |
| 8 consent | ✅ 완료 (2026-11-24, e2e consent 1~13 + 손 확인, 철회 화면은 Phase 2) → [stages/stage-8-consent.md](stages/stage-8-consent.md) |
| 9 refresh/logout | 🔄 진행 중 (발급·rotation·재사용 감지 ✅, logout 설계 중 — 로그인/세션 같이) |
| 10 better-auth 제거 | ✅ (2026-10-19, 앞당김) |

## 8. 학습 로그

> 단계마다: 날짜, 학습자가 이해한 것, 헷갈렸던 것, 리뷰에서 나온 지적. 다음 세션의 설명 깊이 조절에 쓴다.

- 2026-10-12: 학습 시작. 스펙 작성. 단계 0 확인 질문 제시.
- 2026-10-12: 단계 0 답변. state=CSRF 는 정답. code 의 존재 이유, ID/Access Token 방향,
  JWKS 서명 검증은 아직 모름 → 해설 후 오답 노트 기록. 특히 토큰의 **방향(누가 발급, 누가 받음)** 을 헷갈림.
- 2026-10-12: 후속 질문에서 "secret 으로 code 를 연다"는 오개념 발견(0-5). 서명 ≠ 암호화 구분이 약함.
  공개키/개인키를 도장·인감 비유로 재설명, id_token 처리 5단계 설명. 응용 질문 3개 출제.
- 2026-10-12: 응용 결과 Q1 ❌ Q2 ❌ Q3 ✅. 서명 검증 원리가 와닿지 않음 → 토이 RSA 숫자 예시로 설명.
  kid 오개념(0-7) 기록. 다음: jose 로 서명/검증/위조 실습(선택) 후 단계 0 재점검.
- 2026-10-12: 실습은 보류(학습자 요청). "공개키로 푼다" → "확인한다"로 교정(내용은 누구나 읽음).
  `sub` 가 뭔지 질문 → 설명함(IdP 내 불변 사용자 ID, email 대신 (iss, sub) 로 식별). 복습 때 sub vs email 응용 질문 후보.
- 2026-10-12: "공개키로 개인키를 역산하면 뚫리지 않나?" 질문 → 토이 n=33 은 인수분해로 역산 가능, 2048비트는 사실상 불가능하다고 설명.
  실제 위협은 수학이 아니라 개인키 유출과 RP 검증 실수(`alg: none`, 알고리즘 혼동) → 단계 5 에서 RP 가 alg 를 RS256 으로 고정하도록 다룰 것.
- 2026-10-12: 수학 설명이 와닿지 않음 → **수식 대신 비유로 설명할 것**(곱셈↔소인수분해, 스무디). 구현에 수학 이해는 불필요, 규칙만 기억하면 됨을 강조.
- 2026-10-13: 단계 0 복습 출제 (답 대기). R1→0-1, R2→0-5, R3→0-3(방향+iss/aud), R4→0-4·0-7(키 교체), R5→0-6, R6→sub vs email.
- 2026-10-13: 복습 문제를 머릿속에 그리지 못함 → OIDC 개념 전체를 **놀이공원 비유 그림 설명서**로 제작:
  https://claude.ai/artifact/XQvJF897TxoqfGLak7Zg7K (철수=사용자, 놀이공원=RP, 주민센터=IdP, 번호표=code, 신분증=id_token,
  출입증=access_token, 도장/견본=개인키/공개키, 도장 이름표=kid, 손목밴드=세션, 짝꿍 쪽지=state). 앞으로 설명은 이 비유를 재사용.
- 2026-10-13: 질문 "client_id 는 비어있나? 누가 주나? state 는 IdP 가 주나? 로그인 클릭이 RP 서버에서 일어나나?"
  → client_id 는 IdP 가 사전 등록 때 발급, RP 가 설정에 보관해 URL 에 넣음(공개값). state 는 **RP 가 생성**(오개념 0-8).
  로그인 클릭은 RP 서버(/login)로 먼저 감 → RP 서버가 state 생성·쿠키 저장 후 302. 그림 설명서에 반영.
- 2026-10-13: "구글은 RP 를 미리 알 수 없는데 client_id 를 어떻게 등록하나" 혼란 → RP **개발자가 직접** IdP(구글 콘솔)에
  셀프 등록한다고 설명. '등록하는 사람 = IdP 쪽 개발자'로 오해했음. 구글 예시가 잘 통할 것 같음.
- 2026-10-13: 학습자가 개인 노트로 용어·흐름 1~4 정리 → 대부분 정확. 교정: state 를 "RP 가 idp 로 전달"로만 적음(누가 만들고
  누가 비교하는지 빠짐, 0-8 재발 위험), "RP 브라우저" 표현(브라우저는 사용자 것), authorize 의 결과(code 발급) 누락.
- 2026-10-13: "client_id 를 URL 에 넣어도 되나?" → 공개값(이름표)이라 괜찮고, 비밀은 client_secret 뿐이라고 설명.
  막는 장치: redirect_uri 화이트리스트, client_secret, PKCE. 이어서 PKCE 질문 → verifier/challenge 원리, state 와의 차이
  (state=남의 code 주입 막기·RP 가 확인, PKCE=내 code 탈취 막기·IdP 가 확인) 설명. 단계 1 에 RP 쪽 PKCE 생성 항목 추가.
- 2026-10-13: 단계 0 복습 R1~R6 채점: R1 ❌(CSRF 와 혼동), R2 ✅, R3 (1)✅ (2)❌(iss), R4 미응답, R5 △(세션 쿠키 이름 모름), R6 ❌(전제 놓침).
  다음 복습 우선순위: iss vs aud, 토큰이 브라우저로 새는 위험 vs CSRF 구분, 세션 쿠키, R4(키 교체).
- 2026-10-13: R4 재응답 ✅. R5 후속에서 "id_token 을 쿠키로 굽는다" 오개념(0-11). R3 후속 "도메인이 다를 수도" → issuer 는 설정값과 정확히 일치 비교.
- 2026-10-13: 아몬드영 서버(~/github/almondyoung-server) 비교. user-service 가 자체 IdP, admin-web 이 RP.
  RP 는 state·nonce·PKCE·state 비교·code 교환·id_token 검증(iss/aud/RS256 고정)까지 교과서대로. 차이: 세션 ID 대신
  IdP 토큰을 쿠키로 저장(로그아웃 즉시성 약함), id_token 없으면 검증 생략, 백엔드가 레거시 HS256 도 허용. 단계 1~5 구현 때 참고 자료로 쓸 것.
- 2026-10-13: 질문 "세션 DB 조회는 느리지 않나, JWT 장점이 퇴색하나" → 조회 비용(Redis ~1ms 미만, PK 조회 수 ms)은 페이지 처리 대비 미미.
  JWT 장점은 '무결성'이 아니라 '조회 없는(stateless) 검증'이고 대가는 즉시 폐기 불가. 무결성은 세션 방식에서도 문제없음(서버가 원본 보유).
  "RP 의 여러 백엔드" = 한 RP 서비스가 주문/결제/회원 서버로 쪼개진 구조(아몬드영 admin-web → core/wallet/membership).
- 2026-10-15: 단계 0 2차 복습 출제 (답 대기, 쉬운 문장·단계 번호 없이). Q1→0-1(공용 PC 기록: code vs id_token), Q2→0-3(iss/aud 두 토큰),
  Q3→0-8(state 생성·비교 주체), Q4→0-9(친구 앱 등록), Q5→0-6·0-11(세션 쿠키), Q6→0-10(이메일 변경), Q7→state vs PKCE 비교 주체. 복습 후 단계 1 코드 시작 예정.
- 2026-10-15: 2차 복습 채점 Q1 ✅ Q2 ✅ Q3 △ Q4 △ Q5 △ Q6 △ Q7 미응답(→ 해설: state 는 RP 가, PKCE 는 IdP 가 /token 에서 비교).
  패턴: 상황 문제에 원칙만 답하고 결과를 안 씀. 세션 쿠키에 정보가 들어 있다고 여김. 단계 0 완료 처리, 단계 1 시작(apps/rp, 포트 4000).
  기존 포트: web 3000, auth 3001, mail 3002.
- 2026-10-15: 범위 변경 — 이 레포는 IdP 만. RP 는 별도 레포에서(단계 1 과제는 rp-guide.md 로 이동). IdP 는 브라우저+curl 로 테스트.
  직접 구현 issuer 는 `/api/oidc` 로 두어 better-auth `/api/auth` 와 공존. 단계 2(Discovery)부터 시작.
- 2026-10-15: 다시 변경 — 이 레포에 **테스트용 RP(`apps/rp`)** 를 만들기로 함. 실제 서비스 RP 는 별도 레포. 단계 1 부활, 단계 2 과제는 미리 준비해 둠.
- 2026-10-15: 테스트 RP 는 학습자 요청으로 멘토가 구현(Next.js 대신 의존성 없는 `apps/rp/server.mjs`). 학습 대상은 IdP. 학습자는 RP 코드 읽기 과제 후 단계 2 진행.
- 2026-10-15: 테스트 RP 도 삭제하고 **IdP 에만 집중**하기로 확정. RP 메모는 rp-guide.md. 테스트는 브라우저+curl.
  주의: 로컬 3001 포트를 아몬드영 서버가 쓰고 있었음 → 우리 IdP 를 띄울 때 포트 충돌 확인 필요.
- 2026-10-15: 단계 2 discovery 구현(구글 예시 붙여넣기 → 멘토가 미지원 항목 제거·issuer 조립). 학습자가 zod 로 `OIDC_ISSUER`(url, 끝 `/` 금지) 검증 추가 — 좋음.
  PKCE plain 질문 △(2-1). code_challenge 흐름이 그려지지 않음 → 스무디·자물쇠 비유 모두 안 통함.
  **비유보다 시퀀스 다이어그램이 통함**. 학습자 요청으로 앞으로 흐름 설명은 학습자 위키 그림(1~11번)을 기준으로 함:
  https://github.com/nookbox/idp/wiki/%EA%B8%B0%EB%A1%9D-oidc-%EC%A0%95%EB%A6%AC (PKCE·nonce 는 빠져 있음 → 단계 4~6 에서 그 번호에 끼워 설명).
  PKCE plain 질문(2-1) 복습은 단계 6 으로 미룸.
- 2026-10-15: 로컬 IdP 포트를 **3011** 로 변경(.env 만, 운영은 3001 유지). `OIDC_ISSUER` 를 `http://localhost:3011/api/oidc` 로 수정.
- 2026-10-19: discovery 가 401 → better-auth 전역 가드 때문. 라이브러리 `@AllowAnonymous()` 로 공개 처리하기로 함.
  직접 만든 데코레이터는 better-auth 가드가 못 알아봐서 무의미 → Phase 2 에서 가드와 함께 직접 구현. §2 Phase 2 목록에 추가.
- 2026-10-19: 단계 2 완료. 생각해볼 질문 Q1(single source of truth) ✅, Q2(iss 끝 `/`) △ — 결과를 "실패"로만 답하고 범위(전체 사용자)·이유(완전 일치 비교)는 빠짐. 상황 문제에 결과를 끝까지 안 쓰는 패턴 계속.
- 2026-10-19: 단계 3 시작 전 확인 Q1 ✅ Q2 ❌("공개키를 개인키에 대입"). 개인키 = 도장 자체라 위조 서명이 가능하다는 점이 약함. 과제 문서 stages/stage-3-jwks.md 작성.
  설명할 때 "위키"는 "정리 문서 N번(단계 이름)"으로 풀어 쓸 것(학습자가 '위키'가 뭔지 헷갈림).
- 2026-10-19: 학습자 결정 — 서명키 테이블을 `jwks` 로 쓰고 싶어서 **better-auth 전부 제거**. 로그인 불가 상태 감수. 단계 4 전에 최소 로그인/세션 직접 구현 필요.
- 2026-10-19: 단계 3 ① 중 "`d` 가 /jwks 에 섞이면?" → "모르겠다". Q2(개인키 유출) 2회째 실패. 정리 문서 9·10번 기준으로 설명(누구나 id_token 위조 → 10번 검증 통과). 단계 3 완료 때 재확인.
- 2026-10-19: 단계 3 ② 전 질문 "재시작마다 키 새로 만들면?" → "로그인한 사람 검증이 풀림 / 요청한 사람 검증 안 됨" △. 방향은 맞음. 교정: 이미 로그인한 RP 사용자는 RP 자체 세션(11번)이라 영향 없음. 깨지는 건 **재시작 전에 서명됐지만 아직 검증 전인 토큰**(9→10 사이 로그인, 나중에 검증하는 access_token, 로그아웃 id_token_hint). '누가' 범위를 정확히 짚는 연습 계속.
- 2026-10-20: 단계 3 ③ `/jwks` 완료(`{ keys }`, 공개키 6필드만). 학습자가 대화에 개인키를 붙여 넣어 → 로컬 DB 행 삭제 후 새 키로 교체. 학습자 결정 — **개인키 DB 암호화를 단계 3 에서 바로 한다**(미루지 않음).
  주의: schema 의 `active` 기본값은 `false`, 0007 마이그레이션은 `true` → 다음 `db:generate` 때 기본값이 바뀌면 insert 한 새 키가 비활성이 되어 재시작마다 키가 또 생김. insert 에서 `active: true` 를 명시하기로.
- 2026-10-23: 단계 4 ② 완료. 학습자 결정 — 서비스에서 Reader(조회)/Manager(CUD) 분리, 이번엔 Reader 만(Manager 는 ④ code 저장 때). 로거: 요청 흐름은 `AppLogger`+ctx, `onModuleInit` 은 요청이 없어 Nest 기본 `Logger`.
  1단계(throw)/2단계(302) 구분은 "redirect_uri 를 믿을 수 있나"로 이해. 질문: scope 의미, code_challenge_method, state 를 IdP 가 저장하나 → 검사는 안 하지만 정상 흐름에선 ③ 로그인 동안 **들고 가야** 한다고 설명.
  답이 길면 따라오기 어려워함 → **할 일은 짧은 번호 목록으로**.
- 2026-10-26: 테스트 RP 재검토 → 다시 안 만들기로. 단계 4 는 curl, **단계 5 부터 흐름 검증은 e2e 테스트(supertest)** 로(verifier 생성→authorize→code→token 자동화). 로그인은 env `DEV_LOGIN_USER_ID` 로 테스트에서 조절. 테스트 RP 코드는 git 기록·rp-guide.md 에 남아 있음.
- 2026-10-31: 단계 4 ④ 구조 정리. code 발급은 `/authorize` 안에서 Manager 직접 호출이라 입력은 class-validator DTO 말고 일반 타입(`ValidationPipe` 는 HTTP 입력에만 동작). 학습자 결정 — 복잡해지면 Repository 계층을 둔다(§3), 로그인 흐름은 web 에(§2 Phase 2). `OidcService` 의 `jwks` 직접 쿼리는 단계 5 에서 서명 키를 읽을 때 Reader/Manager 로 옮긴다.
- 2026-10-31: 단계 4 완료 확인 6개 통과(302·400·에러 302·DB 에 원문 없음). 생각해볼 질문 채점 → §9 4-13~4-15. PKCE 를 RP 신원 확인으로 혼동(2-5 재발), code 전달 방향 혼동. 5분이 정상 사용자에게 괜찮은지는 결론만 맞음(4-16).
- 2026-10-31: Referer 질문, 1~10번 흐름의 데이터 모양이 헷갈림 → 값 따라가기가 되는 다이어그램 페이지 제작: [flow-data.html](flow-data.html).
- 2026-11-03: 단계 5 시작 전 확인 Q1 △(보내는 값 일부·비교 대상 누락) Q2 △(secret 검사가 PKCE 보다 먼저, 재사용 시 토큰 폐기 누락) → §9 5-1, 5-2. 과제 문서 stages/stage-5-token.md 작성.
  access_token 형식 토론: "JWT 여야 하지 않나" → 형식 자유. /userinfo 위치 ❌(RP 라고 답함, 5-3), JWT 폐기 △(5-4).
  아몬드영·구글·카카오·네이버·Keycloak/Auth0/Okta/Hydra 조사 후 학습자 결정 — **access_token = JWT(RS256, 15분)**. 기준: RP 의 API 여러 개가 직접 검증할 예정. code 재사용은 거절+경고 로그, 이미 나간 토큰은 만료로 끝남. 멘토가 추천을 두 번 바꿔 혼란을 줌 → 앞으로 기준(누가 토큰을 받나)을 먼저 묻고 추천할 것.
- 2026-11-03~04: 단계 5 ① 입력 검증, ② client 인증 완료. 학습자 결정 — client_secret 해시를 sha256 → **bcrypt**(아몬드영과 같게). 랜덤 32바이트 secret 이라 sha256 도 충분하다고 설명한 뒤의 선택. 401·WWW-Authenticate 의미, 인가 서버=IdP, reason/region 혼동. 조각을 작게 나눠야 따라옴(한 번에 여러 지적 → "음?").
- 2026-11-04: 학습자 결정 — 계층을 아몬드영과 같게 바꿈(§3). 멘토가 리팩터링: `OidcRepository` 신설(jwks·client·code·user 쿼리), `OidcClientReader` → `OidcReader`(+ /jwks 응답), 키 생성·authorize 검증·client 인증을 Service → `OidcManager`, Service 는 위임만, 컨트롤러는 Service 만 부름. discovery·jwks·authorize(정상/잘못된 client/openid 없음)·token(맞는/틀린 secret) 회귀 확인.
- 2026-11-05: 단계 5 ③ code 검증(`OidcManager.validateCode`) 작성 중. 계층 규칙 정리 — Manager 안에서 **조회는 Reader, 쓰기는 Repository**(아몬드영 `archive.manager`·`waybill.manager` 확인. 쓰기 직전 재확인 조회만 repo 직접 허용). 주입 이름은 Reader·Repository 가 하나씩이면 `reader`/`repo`, 여러 개면 풀네임. Manager 는 이유 문자열 반환, `res.status` 는 컨트롤러(아몬드영은 throw→전역 필터, OIDC 는 스펙 에러 모양 때문에 다르게 — §3). `oidc_clients`(RP 1개=행 1개, 허용 목록 배열) vs `oidc_authorization_codes`(로그인 1번=행 1개, 실제 쓴 uri 하나) 구분이 학습자에게 "조금씩 잡힘".
- 2026-11-08: 단계 5 ③ code 검증 + ④ 소진 완료. 학습자가 `validateCode`(7개 검사 + `markCodeUsed` 조건부 update, 동시 요청 대비)를 작성. 멘토 수정: 컨트롤러에서 결과 처리(`typeof === 'string'` → warn `{reason}` + 400 `invalid_grant`), 학습자가 실수로 깨뜨린 Service `authenticateClient` 의 `return` 복구. 실서버로 확인: 틀린 verifier/redirect/없는 code/재사용 → 400 invalid_grant(로그 reason 각각), 정상 → 200. 헷갈린 점: 컨트롤러 변수는 body 에서 꺼낸 스펙 이름(`redirect_uri`) 그대로, 위임 메서드는 "기존 메서드 안"이 아니라 "옆에 새로".
- 2026-11-10: 단계 5 ⑤ 토큰 발급(id_token scope claim 포함, access_token, no-store 헤더) + ⑥ 재사용 warn 로그 완료. user 조회를 `users` 모듈(UsersReader/UsersRepository)로 분리. ⑥ 질문 "랜덤 토큰이면 무엇을 저장?" → "해시" △ (핵심은 토큰 해시 **↔ 발급한 code 연결**). e2e 뼈대 작성(`oidc.e2e.spec.ts`, jest 가 ESM 전용 `jose`·`uuid` 를 변환하도록 `transformIgnorePatterns` 추가). 학습자 피드백: "e2e 부터 짰으면 흐름이 더 와닿았을 것" → **단계 7 부터는 e2e 를 먼저 쓰고 구현(TDD)**.
- 2026-11-14: 단계 5 완료(e2e 7개). 단계 6 ① e2e 8·9 추가(code_challenge 없음 → 302 `error=invalid_request`, code_verifier 없음 → 400 `invalid_request`). 헷갈린 점: `it` 안에서 `return` 대신 `expect`, `searchParams.get` 에는 키 이름만, `postToken` 이 돌려주는 건 id_token 이 아니라 응답 전체, 테스트의 kid 는 DB 가 아니라 토큰에서(확인은 바깥에서만, DB 는 준비용). ② 확인 질문 Q1 △, Q2(plain) ❌ → 6-1, 6-2.
- 2026-11-19: 단계 7 e2e 10~14 초록불. /userinfo 401 은 `@Res()` + 컨트롤러 private 도우미 `bearerUnauthorized`(헤더 없음 → `Bearer`, 토큰 불량 → `Bearer error="invalid_token"` + body). `jwtVerify` 가 throw → 잡지 않으면 500 → Manager 에서 try/catch 로 `'token_verify_failed'` 리턴(이유 문자열은 HTTP 코드가 아니라 **왜**). 13(id_token 보냄)·14(만료)는 `typ`·`exp` 검사 덕에 구현 없이 바로 초록불, 14 는 서버 서명 키로 `exp` 만 과거로 다시 서명. 헷갈린 점: `payload.scope` 가 `unknown`(jose 는 표준 claim 만 타입을 앎), "user 값을 그냥 claim 으로 쓰면?" → 값은 user, **넣을지는 scope**. 비교: almondyoung-server `getUserInfo` 는 scope 무시(1st party 전제), 대신 탈퇴·휴면 사용자 401 → 우리도 e2e 16 으로 추가.
- 2026-11-21: 단계 7 완료(e2e 15~18 추가, 전체 18개 초록불). 15: scope claim 은 **id_token 의 claim 을 정답**으로 비교(DB 안 봄), `toBeDefined()` 로 `undefined === undefined` 통과 방지, 구현 되돌려 빨간불 확인. 16: `sub` 만 없는 id 로 다시 서명 → `'user_not_found'`. 17: `aud` 는 client 가 여럿이라 `jwtVerify` 에 고정 불가 → `getClient(aud)`(`string | string[]` 처리) → `'unknown_client'`. scope→claim 규칙을 순수 함수 `scopeToClaims(scope, user)` 로 뺌(필요한 값만 받기, 이름은 변환이라 get 아님). 응답 타입 `UserInfoResDto`, 액세스 토큰 내부 모양 `types/oidc.types.ts` 의 `AccessTokenPayload`(scope 는 객체가 아니라 공백 구분 문자열). 헷갈린 점: `??` vs `&&`(includes 는 null 이 안 됨), `...` 펼치기 없이 키로 감싸면 한 겹 더 생김, 이유 문자열(로그용·자유) vs 에러 코드(응답용·스펙 값), Reader 가 왜 있나(Repository 는 읽기·쓰기 둘 다, Reader 는 읽어서 쓸 모양으로). 실수: 16 을 14 복사본으로 둠(만료 때문에 401 → 검증 대상이 아님), 17 에서 `SignJWT` 를 `.sign()` 안 해 엉뚱한 이유로 초록불, `getClient(payload.sub)`, `'open id'` 띄어쓰기, `res.body.openid` 검사(→ 7-4).
- 2026-11-22: 단계 8 시작. 확인 질문 8-1 ✅ 8-2 ✅ 8-3 △(동의 키에 client 빠짐). e2e 를 `e2e/` 폴더로 분리(`helpers.ts` + `token`·`userinfo`·`consent` spec, 각 spec 맨 위 `dotenv/config` 필수). 설계 의논: 동의 화면은 web. 요청 전달 방식 3가지 비교 — A URL 그대로(조작 가능), B 번호표(node-oidc-provider `Interaction`), C 서명된 URL(better-auth: 정렬 후 HMAC `sig` + `exp`, DB 없음). **학습자 결정 C** (이유: 간단, 재사용돼도 redirect_uri·secret·verifier 가 막음). 챙길 것: 서명에 사용자 id, POST CSRF, HMAC 키 env. 헷갈린 점: CSRF 는 가로채기가 아니라 **남의 이름으로 요청 위조**, A 의 핵심 문제는 CSRF 보다 **조작**. 멘토 정정: 처음에 옛 better-auth 화면을 보고 "번호표 방식"이라 했으나 소스 확인 결과 서명된 URL.

- 2026-11-22 (2): 단계 8 서버 구현 — 학습자 요청으로 **멘토가 e2e 10개 + 구현을 작성**, 학습자는 검수. `oidc_consents`(PK user+client, FK cascade, migration 0012), env `OIDC_CONSENT_SECRET`·`WEB_URL`. Manager: `needsConsent`(skipConsent → 저장 동의가 요청 scope 를 `every` 로 다 덮나), `makeConsentUrl`(정렬 HMAC, 사용자 id 는 URL 에 안 싣고 서명에만), `verifyConsentQuery`(`timingSafeEqual` + exp 10분), `decideConsent`(재검증 → 거부 `access_denied` / 허용 scope 는 요청 범위 안 + openid 필수 → 동의는 예전+이번 합쳐 저장, code scope 는 이번 허락분). `POST /api/oidc/consent` 는 Origin 검사(CSRF, 403) → 200 `{ url }`. 전체 e2e 28개 초록. 이름 결정: `build*` → `make*` ("빌드"와 헷갈려서, `create` 는 DB 생성 느낌이라 제외). 짚은 문법: `every`(전부 통과?) vs `some`, `!` 는 줄 전체 결과를 뒤집음, `Object.entries`, `filter(Boolean)`.

- 2026-11-23: 단계 8 동의 화면(web `/consent`) — 멘토 초안 → 학습자가 디자인 반복(넷플릭스 틀 + NOOKBOX 버튼). 짚은 것: 팝업이든 전체 탭이든 IdP 페이지는 하나(창을 여는 건 RP), `use()` = 클라이언트 컴포넌트의 await, `push` 로 state 배열을 고치면 화면이 안 바뀜(같은 참조) → 새 배열, `useTransition`, 누른 버튼에만 스피너, `spinnerOnly` prop + JSDoc(호버 설명은 prop 에), 에러를 지웠다 다시 띄우면 레이아웃 시프트, `break-keep`(한글 단어 중간 줄바꿈 방지), `role="alert"`, `key` 를 바꿔 애니메이션 재생, `motion-safe:`. 이메일 필수 여부: 식별은 `sub` 로 충분, email 은 선택. 손 확인 3개 통과(허용 → code / 재요청 → 건너뜀 / 거부 → access_denied, 개발용 client `dev-consent`). 거부도 서명 확인하는 이유 = 오픈 리다이렉트 방지. 발견: 로컬 env 포트 3001/3011 불일치.
- 2026-11-24: 단계 8 동의 철회 — 설계는 학습자 답(DELETE, Origin 은 IdP web 만, 항상 204), e2e 11 학습자·12·13 멘토, 구현은 학습자(Repository → Manager → Service → Controller). 짚은 것: Origin 검사를 `origin && ...` 로 쓰면 헤더 없는 요청이 통과 → POST consent 와 같이 `new URL(env.WEB_URL).origin` 완전 일치. `@Res()` 를 쓰면 `@HttpCode` 무시·직접 `send()` 필요(`passthrough: true` 면 데코레이터 가능) → 이 컨트롤러는 `res` 로 통일. 에러 이름은 같은 상황이면 API 끼리 맞추기(`access_denied`·`login_required`). 단계 8 완료.
- 2026-12-05: **학습 방식 변경**(§1, 멘토 구현 + 학습자 리뷰·토론). 단계 9 `grant_type=refresh_token` — 설계는 학습자 답(9-4)을 바탕으로, 구현은 멘토. `used_at` 컬럼 추가(0014, 학습자 선택: revoked 만으론 "교환돼서 죽음" vs "폐기돼서 죽음" 구분 불가). 검사 순서: 존재 → client 일치 → 이미 씀(계열 폐기) → 폐기됨 → 만료 → 원자적 사용 처리(0행이면 재사용으로 보고 계열 폐기) → 같은 family 로 재발급. 응답에 id_token 은 안 줌(선택 사항, auth_time 없음). 설계 변경: 동의 확인을 refresh 시점 대신 **철회 시점에 토큰 폐기**로(skipConsent client 는 동의 행이 없어 e2e 7 을 못 막음) → `deleteConsentAndRevokeTokens` 로 동의 삭제 + 토큰 폐기를 한 트랜잭션에 묶어 "동의만 지우는" 길을 없앰. lint: transaction 콜백 안 `this.db` 금지(`no-restricted-syntax`). `Tx` 타입(`Parameters<Parameters<Database['transaction']>[0]>[0]`, 아몬드영 `TxFor` 와 같은 방식) 추가. 리뷰에서 짚은 것: `Date.now()` 는 UTC epoch ms 라 시간대 무관 + 발급·비교가 같은 앱 시계, `returning()` 은 PK 조건이라 0 또는 1행 → `const [row]` + `!!row` 로 정리(`markCodeUsed` 도), "원자적" = 확인과 변경을 조건부 UPDATE 한 번으로, `!client?.skipConsent` 진리표, tx 전파 방식 3가지(인자 전달 / CLS 데코레이터 / withTx).
- 2026-12-05 (2): 단계 9 logout 설계 토론. 확인 질문 9-5 ❌(오픈 리다이렉트), 9-6 △(logout CSRF), 9-7 ❌(만료 hint 수락), 9-8 △. 결정: 로그아웃은 세션만 종료·토큰 폐기 안 함(표준 조사: OIDC Back-Channel §2.7, Keycloak·Auth0·Okta·node-oidc-provider), `/revoke` 는 Phase 2 보류, **로그인/세션을 지금 같이 구현**(2026-10-20 결정 뒤집음). 비교: 아몬드영 `endSession` 은 IdP 세션 쿠키로 사용자 식별 후 `revokeAllUserTokens`(1st party 일괄), storefront 는 IdP 토큰을 쿠키에 들고 user-service 호출, clip 은 `sub` 로 계정 upsert 후 자체 JWT(소셜 로그인 형) + 로그아웃 때 IdP refresh revoke. 짚은 것: 1st/3rd party(누가 RP 를 운영하나), 세션 두 층(IdP 세션 하나 + RP 세션 각자), RP 회원 매칭은 email 이 아니라 `sub`. 이어서: RP 자체 토큰(access JWT + refresh 랜덤, 보통 테이블 필요 — 웹 RP 는 서버 세션이 더 단순) vs IdP 토큰 구분. **IdP 는 자기가 발급한 것만 끊을 수 있다** → IdP 에서 사용자를 밴해도 RP 자체 세션은 RP 만료까지 유지. 메우는 법: Back-Channel Logout(즉시) / **RP 가 자기 세션 갱신 때 IdP refresh token 으로 IdP 에 확인**(거절이면 RP 세션도 종료) / RP 세션 짧게. → "자체 JWT 만 쓰는 RP 는 IdP refresh token 불필요" 는 **IdP 밴·폐기를 RP 에 반영할 필요가 없을 때만** 맞음. 밴은 두 층: IdP(계정 전체) vs RP 관리자(그 서비스만, RP 자체 관리 화면·테이블). **학습자 결정: RP 는 갱신 때 IdP 에 확인 안 함**(소셜 로그인 국룰). IdP 통밴의 즉시 반영이 필요해지면 Back-Channel Logout 으로(사내 SSO 류의 표준 해법, Okta/Azure AD 는 SCIM·CAE 도)

## 9. 오답 노트 (복습용)

> 상태: ✅ 정답 · △ 부분 정답 · ❌ 오답/모름. 복습할 때마다 `→ 날짜 결과` 를 이어 붙인다.
> 응용 질문은 아래 "핵심 포인트"를 다른 각도에서 묻는다.

### 단계 0 — 흐름 이해

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 0-1 | 2026-10-12 | 토큰 대신 code 를 거치는 이유 | "등록된 RP 인지 확인하려고?" | △ | 브라우저(front-channel)는 URL 이 히스토리·Referer·로그·확장프로그램으로 새는 **불안전한 통로**다. 그래서 거기엔 단독으로 쓸모없는 1회용 code 만 싣는다. 토큰은 서버 간(back-channel)에서 client_secret(+PKCE)으로 **RP 를 인증한 뒤에만** 받는다. 답의 "RP 확인"은 token 단계의 client 인증 부분이라 반은 맞음 | 2026-10-13 복습 R1(callback 으로 id_token 직접 전달) → ❌ "CSRF 에 취약". CSRF 는 state 담당. 정답: 토큰이 주소창·기록·Referer 로 새고, 주운 사람이 secret 없이 바로 사용 가능 / 2026-10-15 Q1(공용 PC 기록) → ✅ code 는 1회용·만료라 실패, id_token 은 성공 가능. (secret 필요 언급은 빠짐) / 2026-10-20 단계 4 시작 때 "authorize 에서 진짜 토큰을 주나?" 질문 → authorize 는 code 만, 토큰은 단계 5 /token. 단계 4·5 경계가 아직 흐림 |
| 0-2 | 2026-10-12 | `state` 의 목적 | "CSRF 방지" | ✅ | 공격자가 자기 code 를 담은 callback URL 을 피해자 브라우저에 열게 하면, 피해자가 **공격자 계정으로 로그인**된다(login CSRF). RP 가 보낸 요청과 돌아온 callback 을 state 로 묶어 막는다 | |
| 0-3 | 2026-10-12 | ID Token vs Access Token | "ID Token 은 RP 가 IdP 에 보내고, 등록돼 있으면 Access Token 발급" | ❌ | **둘 다 IdP 가 발급해서 RP 에게 준다.** ID Token: RP 가 직접 읽는 "누가 로그인했나" 증명서(`aud`=RP 의 client_id). API 에 보내면 안 됨. Access Token: RP 가 API(예: /userinfo)에 `Bearer` 로 보내는 **출입증**. RP 는 내용을 해석하지 않는다. 인증(누구냐) vs 인가(뭘 해도 되냐) | 2026-10-12 응용 Q3(타 RP 의 id_token 재사용) → ✅ `aud` 확인 정답. 단 처음에 "발급처?"라고 해 `iss`(발급자)와 `aud`(수신자) 구분이 약함 / 2026-10-13 복습 R3 (1) 발급 방향 IdP→RP ✅ (2) iss=evil.com 토큰을 "받는다" ❌ → iss 가 우리 IdP 가 아니면 거절. aud=shop 만 보고 통과시킴 (iss/aud 역할 구분 아직 약함). 후속: "IdP 도메인이 다를 수도 있지 않나" → RP 는 신뢰할 issuer 를 설정에 **정확한 문자열**로 갖고 있고 완전 일치만 통과, 라고 설명 / 2026-10-15 Q2 → ✅ A 는 aud, B 는 iss 로 거절. iss/aud 구분 해결 |
| 0-4 | 2026-10-12 | id_token 서명 검증 키와 출처 | "모르겠다" | ❌ | IdP 는 **개인키**로 서명하고, RP 는 IdP 의 **공개키**로 검증한다. 공개키는 discovery 문서의 `jwks_uri`(`/jwks`)에서 가져오고, JWT 헤더의 `kid` 로 어떤 키인지 고른다. 공개키라 누구나 받아도 안전하다 | 2026-10-12 응용 Q2(공격자가 자기 개인키로 서명) → ❌ 모름. 토이 RSA 숫자 예시로 재설명 / 2026-10-13 복습 R4(옛 공개키 삭제) → ✅ "검증이 안 됨" |
| 0-5 | 2026-10-12 | (0-1 해설 후 후속 질문에서 드러난 오개념) code 를 RP 가 어떻게 쓰나 | "RP 가 시크릿키로 code 를 여는 것?" | ❌ | code 는 **암호화된 것이 아니라 그냥 랜덤 문자열(번호표)**. RP 는 아무것도 열지 않고 code + client_id + client_secret 을 **IdP 의 /token 에 같이 보낸다**. IdP 가 DB 에서 code 를 찾아 "이 code 를 받은 client 가 맞나, secret 이 맞나" 확인 후 토큰을 준다. secret 은 복호화 키가 아니라 RP 의 **비밀번호** | 2026-10-12 응용 Q1(히스토리에서 code 탈취) → ❌ "code 값이 없어서"라고 답함. 공격자는 code 를 **이미 가졌다**. 없는 건 client_secret(+PKCE code_verifier). code 의 1회용·짧은 만료도 방어선 / 2026-10-13 복습 R2 → ✅ 핵심 정답(code 엔 정보 없음, IdP 가 DB 대조). 보충: "해시키"가 아니라 그냥 랜덤 문자열, secret 확인·1회용 사용 처리 언급 누락 |
| 0-6 | 2026-10-12 | (개념 질문) RP 는 id_token 을 받아서 뭘 하나 | "어떻게 처리하는지 모르겠다" | ❌ | ① JWT 헤더의 `kid` 로 JWKS 에서 공개키 선택 → ② 서명 검증 → ③ `iss`/`aud`/`exp`/`nonce` 확인 → ④ `sub` 로 RP 자체 DB 의 사용자 찾기/생성 → ⑤ **RP 자체 세션 쿠키 발급**. 그 뒤 id_token 은 더 쓰지 않는다 (호텔 체크인 때 신분증 확인 → 방 키 발급 비유) | 2026-10-13 복습 R5 → △ "RP 가 발급한 access token" 으로 답함. RP 자체 로그인 상태라는 방향은 맞지만 이름은 **세션 쿠키**. access token 은 IdP 가 발급 |
| 0-7 | 2026-10-12 | (개념 질문) JWT 헤더의 `kid` | "토큰마다 랜덤 발급? 개인키 여러 개와 매칭?" | ❌ | `kid` 는 **키 쌍의 이름표**. 키 쌍을 만들 때 한 번 정해지고(UUID 등), 그 키로 서명한 모든 토큰에 같은 kid 가 들어간다. IdP 는 보통 활성 개인키 1개로 서명하고 헤더에 그 kid 를 적는다. RP 는 JWKS(공개키 목록)에서 같은 kid 의 **공개키**를 찾는다. 매칭은 RP 쪽에서 공개키와 하는 것 | 2026-10-13 복습 R4 → ✅ (kid 로 찾을 공개키가 없어 실패 → 옛 키 잠시 유지 필요) |
| 0-8 | 2026-10-13 | (개념 질문) state 는 누가 만드나 | "state 는 IdP 가 주는 것" | ❌ | **RP 가 만든다.** RP 서버가 랜덤 state 를 만들어 쿠키에 저장하고 authorize URL 에 넣는다. IdP 는 손대지 않고 callback 에 그대로 돌려줄 뿐. RP 가 만든 값이어야 "내가 보낸 요청의 응답인가"를 RP 가 확인할 수 있다 | 2026-10-15 Q3 → △ RP 생성·IdP 그대로 반환 ✅, **비교 주체(RP)** 언급 누락 |
| 0-9 | 2026-10-13 | (개념 질문) client 등록은 누가 하나 | "구글은 RP 를 미리 모르는데 어떻게 등록?" | ❌ | 등록은 **RP 쪽 개발자가 IdP 에 셀프로** 한다. 예: 구글 로그인을 붙이려는 개발자가 Google Cloud Console 에서 OAuth 클라이언트를 만들고 redirect URI 입력 → client_id/secret 받아 자기 .env 에. IdP 에 미리 등록 안 된 RP 는 로그인 요청 자체가 거부된다 | 2026-10-15 Q4 → △ 등록·.env ✅, 받는 것에 client_id 와 redirect_uri 등록 누락(secret 만 언급) |
| 0-10 | 2026-10-13 | (복습 R6) RP 가 email 로 회원을 찾을 때, 탈퇴한 철수의 이메일로 영희가 재가입 후 로그인 | "아무 일도 없다. sub 기준이라서" | ❌ | 문제 전제가 **email 로 찾는 RP**. 영희가 로그인하면 RP 는 email 이 같으니 **철수의 RP 계정으로 로그인**시킨다 → 영희가 철수의 주문·주소·결제정보를 봄. 그래서 sub(+iss) 로 찾아야 한다. 문제 전제를 놓치고 정답 원칙만 답함 | 2026-10-15 Q6 → △ "sub 로 찾아야" 원칙만 답하고 두 경우 결과는 답 안 함(R6 과 같은 패턴). 정답: email → 못 찾아 새 회원 중복 생성·주문내역 잃음 / sub → 같은 철수, 이메일만 갱신 |
| 0-11 | 2026-10-13 | (R5 후속) RP 세션 쿠키의 정체 | "IdP 가 발급한 id_token 을 Set-Cookie 하는 것?" | ❌ | 아니다. RP 가 **자기 손으로 만든 랜덤 세션 ID** 를 쿠키로 준다. RP DB 에 `세션ID → RP 회원 id` 로 저장. id_token 은 로그인 순간 검사에만 쓰고 쿠키에 넣지 않는다(놀이공원: 신분증은 돌려주고 손목밴드를 새로 채워줌) | 보충: 이건 교과서 방식. 아몬드영 admin-web 처럼 IdP 토큰(access/refresh/id)을 그대로 쿠키에 굽는 방식도 실무에 있음 → 둘 다 존재, 장단점 차이 / 2026-10-15 Q5 → △ RP 가 만듦 ✅, 그러나 "쿠키에서 sub 를 추출" → 쿠키엔 정보 없음. 세션 테이블에서 세션ID→회원 조회. 오개념 잔존 |

### 단계 2 — Discovery

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 2-1 | 2026-10-15 | PKCE `plain` 을 허용하면 authorize·callback URL 을 본 공격자가 얻는 것 | "거의 토큰을 얻은 것, IdP 정보를 얻은 것" / S256 이면 "해시가 안 맞음" | △ | plain 이면 URL 의 code_challenge 가 곧 **code_verifier** → callback 의 code 와 함께 /token 의 PKCE 검사 통과. (단 우리는 client_secret_basic 이라 secret 까지 있어야 토큰 획득 — PKCE 는 secret 이 없거나 샌 경우의 추가 방어선.) S256 이면 URL 엔 해시만 있고 해시는 되돌릴 수 없어 verifier 를 모름 → IdP 비교 실패. 흐름이 머리에 안 그려진다고 함 → 스무디 비유로 재설명 | |
| 2-2 | 2026-10-15 | (위키 흐름 기준) 주소창에 보이는 번호 | "2번, 7번" | △ | 4번(authorize URL)·7번(callback URL). 2번은 RP 서버 안이라 아무도 못 봄 | |
| 2-3 | 2026-10-15 | PKCE 비밀값 원본이 RP 밖으로 나가는 번호 | "9번" | ❌ | **8번**(RP→IdP /token, 서버끼리). 9번은 IdP→RP 응답 | |
| 2-4 | 2026-10-15 | 6번에서 code 를 훔친 도둑이 /token 에 더 필요한 것 | "state 값" | ❌ | **client_secret + PKCE 비밀값(code_verifier)**. state 는 /token 에 안 보내고, 6번 URL 에 이미 보여서 비밀도 아님. state 는 7번에서 RP 가 쿠키와 비교하는 용도 | |
| 2-5 | 2026-10-19 | 위키 8번 값 중 도둑이 모르는 것 | "client_secret, code_verifier" + "둘이 같은 말 아님?" | ✅ | 정답. 차이: secret=**RP 고정 비밀번호**(등록 때 1번 발급, 모든 로그인에 같은 값, "shop 이 보냈다" 증명) / verifier=**로그인 1번마다 새로 만드는 1회용**(2번에서 생성, "이 로그인을 시작한 쪽" 증명). secret 을 못 숨기는 앱(모바일·SPA)·secret 유출 시 PKCE 가 막아줌 | |
| 2-6 | 2026-10-19 | id_token 의 iss 끝에 `/` 가 하나 더 붙으면 | "인식을 못하고 실패" | △ | RP 는 설정에 둔 issuer 와 iss 를 **완전 일치**로 비교(정규화 안 함) → 거절. 한 사람이 아니라 **모든 사용자 로그인이 실패**. 그래서 issuer 는 env 한 곳에서만 만들고 zod 로 끝 `/` 금지 | |

### 단계 3 — 서명키 & JWKS

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 3-1 | 2026-10-19 | 서명하는 키 / 확인하는 키 | "개인키, 공개키" | ✅ | IdP 가 개인키로 서명, RP 가 /jwks 의 공개키로 확인 | |
| 3-2 | 2026-10-19 | /jwks 에 개인키가 새면 | "해커가 다른 사람의 공개키를 개인키에 대입시켜 로그인" | ❌ | 대입 같은 건 없다. 개인키를 가진 **누구나** 아무 `sub`(예: 철수)로 **가짜 id_token 을 직접 서명**해 만들 수 있고, RP 는 공개키로 확인해도 진짜와 구별 못 해 통과 → 우리 IdP 를 믿는 **모든 RP 에서 모든 사용자로** 로그인 가능. 대응: 즉시 새 키로 교체하고 샌 키를 /jwks 에서 제거 | |
| 3-3 | 2026-10-19 | (개념 질문) id_token 이 jwks 의 개인키인가 | "id_token 이 jwks 의 개인키를 말하는 거 아니지?" | △ | 다르다. id_token = 개인키로 **도장 찍힌 증명서**(JWT: header.payload.signature, 로그인마다 새로 발급). 개인키 = **도장**(IdP DB 에만, 밖으로 안 나감). 연결 고리는 header 의 `kid` → /jwks 에서 같은 kid 의 공개키로 서명 확인 | |
| 3-4 | 2026-10-20 | kid·alg·use 를 저장 때 vs 응답 때 붙이기 | "B(응답 때). 응답 = RP 로그인 응답이니까" | △ | 선택 B 는 OK, 이유가 틀림. 여기서 "응답"은 **`GET /jwks` 의 응답**이지 로그인 응답(9번 `/token` 응답)이 아니다. RP 는 10번 id_token 검증 때 /jwks 를 **따로** 호출(보통 캐시). B 의 진짜 이유: `kid` 는 이미 컬럼에 있으니 public_jwk 에 또 넣으면 중복 → 둘이 어긋날 수 있음 | |
| 3-5 | 2026-10-20 | /jwks 에 active=false 옛 키도 넣나 | "넣는다. 옛 공개키로 로그인된 사용자가 있을 수 있어서" | △ | 넣는 건 맞음. 정확한 이유: 교체 **직전에 옛 개인키로 서명된 id_token** 이 아직 RP 의 10번 검증 전일 수 있음 → kid 로 찾을 공개키가 없으면 검증 실패. 이미 로그인 끝난 사용자는 RP 세션 쿠키를 쓰므로 무관(0-6). 옛 키는 영원히가 아니라 그 키로 서명한 토큰 만료 시간이 지나면 제거 | 2026-10-20 재확인(A 즉시 삭제 시나리오) → ✅ "검증하던 사용자가 A 를 못 찾아 실패". 주어 교정: 검증은 사용자가 아니라 **RP** 가 함 |
| 3-6 | 2026-10-20 | 암호화 키를 같은 DB 에 두면 (DB 통째 유출 가정) | "토큰을 탈취할 수 있고 다른 사람으로 위장해서 로그인" | △ | 결과(위장 로그인)는 맞음. 빠진 연결고리: 탈취 대상은 토큰이 아니라 **암호화 키 + 암호화된 개인키** → 바로 복호화 → 개인키 획득 → 3-2 와 같음(아무 `sub` 로 id_token 위조 → **모든 RP 에서 모든 사용자**). 핵심: 자물쇠 옆에 열쇠를 두면 암호화는 의미 없음. 키는 DB 와 **다른 곳**(env/KMS)에 둬야 DB 만 샐 때 개인키가 안전 | |

### 단계 4 — authorize

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 4-1 | 2026-10-20 | redirect_uri 를 prefix 로만 비교하면 (`callback.evil.com`, `callback/../steal`) | "csrf 공격이 위험함" | ❌ | CSRF 아님(그건 state 가 막는 것). 7번 302 가 **code 를 공격자 주소로 배달** → 공격자가 피해자의 code 를 손에 넣음 = authorization code 유출. 이걸로 피해자 계정으로 로그인 시도(code 주입). PKCE·client_secret 이 2차로 막아도 1차 방어선은 **정확히 일치** | |
| 4-2 | 2026-10-20 | client_id 가 틀리면 왜 redirect 안 하고 IdP 화면에 에러? | "잘 모르겠음" | ❌ | client_id 를 모르면 그 redirect_uri 가 **등록된 값인지 확인할 방법이 없음** → 그대로 보내면 open redirect. 공격자가 `idp.com/authorize?client_id=가짜&redirect_uri=피싱사이트` 링크를 뿌리면 사용자는 믿을 만한 IdP 주소를 눌렀는데 피싱 사이트로 튕겨 감. 확인 안 된 주소로는 절대 보내지 않는다 | |
| 4-3 | 2026-10-20 | (개념 질문) code 가 client_id 인가 | "code 는 client_id 를 말하는 건가" | ❌ | 다르다. client_id = **RP 의 이름표**(등록 때 1번, 공개, 모든 로그인에 같은 값, 4번 URL 에 RP 가 실어 보냄). code = **IdP 가 로그인 1번마다 새로 만드는 1회용 교환권**(랜덤, 1분 만료, 7번 URL 로 IdP 가 돌려줌, 8번에서 토큰으로 바꾸면 끝). 8번에 둘이 같이 가서 "이 code 가 이 client 에게 발급된 게 맞나"를 대조 | |
| 4-4 | 2026-10-21 | client_secret 은 왜 암호화가 아니라 해시? | "secret 은 RP 의 code 랑 매칭하는 것. 그래서 해시만 있어도 충분" | △ | 결론(해시면 충분)은 맞음, 역할이 틀림. secret 은 code 와 매칭하는 값이 아니라 **RP 의 비밀번호**("내가 진짜 shop") — code↔RP 대조는 code 에 묶어 둔 `client_id` 로 함. IdP 는 받은 secret 을 해시해서 저장된 해시와 **같은지만** 보면 됨 → 원문 불필요 → 되돌릴 수 없는 해시. 개인키는 서명할 때 **원문이 필요** → 되돌릴 수 있는 암호화 | 2026-10-21 이어서 "secret 은 RP·IdP 둘 다 env 에 두는 것 아님?" → 흐름이 안 그려짐. 등록(0번) 때 IdP 가 생성 → RP 는 **원문을 env** 에, IdP 는 **해시를 DB `oidc_client`** 에(RP 가 여러 개라 env 불가) → 8번에 RP 가 원문 전송, IdP 가 해시해서 비교. 시퀀스로 설명 → 이어서 "oidc_client 가 털려도 해시라 괜찮다, 원문은 RP 만 안다" ✅ 스스로 정리 |
| 4-5 | 2026-10-21 | (개념 질문) secret 은 노출돼도 상관없나 | "어떤 RP 인지 비교만 하니까 노출돼도 상관없고, 개인정보 위험이 없어서 해시로 한다" | ❌ | 반대. 노출되면 **위험**하다 — secret 을 가진 사람은 8번에서 **shop 행세**를 할 수 있음(훔친 code + secret → 토큰 시도, PKCE 가 마지막 방어선). 해시로 저장하는 이유가 바로 "위험하니까": DB 가 털려도 원문이 없게. 노출되면 새 secret 발급·교체. 노출돼도 되는 건 `client_id` 쪽 | 2026-10-21 바로 재확인 "client_id 는 털려도 되고 secret 만 안 털리면 되나" → ✅ (아이디/비밀번호 구조) |
| 4-6 | 2026-10-23 | redirect_uris 는 왜 배열? | "모르겠다" | ❌ | RP 하나가 callback 주소를 여러 개 가짐: 환경별(localhost·staging·운영), 도메인별(www·app), 앱(모바일 custom scheme). 배열이어도 비교는 **그중 하나와 정확히 일치**(4-1). "목록에 비슷한 게 있으면 통과"가 아님 | |
| 4-7 | 2026-10-23 | seed 재실행 때 새 secret 을 출력하면 | "해시와 안 맞음, 복사하면 검증할 때 에러" | ✅ | 맞음. 정확히: **8번 `/token`** 에서 IdP 가 hash(받은 secret) ≠ 저장된 해시 → `invalid_client`(401). 4~7번(로그인·code 발급)은 다 성공하고 마지막에만 실패해서 원인 찾기 어려움 → 그래서 이미 있으면 secret 을 **출력하지 않는다** | |
| 4-8 | 2026-10-23 | (학습자 제안) redirect_uri 를 `//` 제거 등 정규화한 뒤 비교 | "프론트가 준 값을 정규화해서 검사해야 할 것 같다" | ❌ | 4-1 과 충돌. 정규화는 통과 범위를 **넓히기만** 함(등록 안 한 문자열도 통과). IdP 정규화기와 브라우저의 URL 해석이 다르면 그 틈으로 code 가 딴 데로 감. 스펙(OIDC Core 3.1.2.1, RFC 9700)은 **단순 문자열 비교**. RP 가 다른 형태로 보내면 RP 버그 → 등록값을 고치지 IdP 가 맞춰주지 않음 | |
| 4-9 | 2026-10-23 | (학습자 제안) 1단계 에러 메시지가 자세하면 해커에게 유리? | "client 없음 / redirect_uri 불일치를 나눠 보여주면 위험할 것 같다" | △ | 통일해도 OK 지만 이득은 작음: `client_id` 는 원래 공개값(4-5)이라 "있다/없다"를 알려줘도 잃는 게 거의 없음. 1단계의 진짜 보안 포인트는 메시지가 아니라 **redirect 하지 않는 것**(4-2). 자세한 원인은 서버 로그에 남기고 화면은 한 문장으로 — 이게 흔한 절충 | |
| 4-10 | 2026-10-26 | (개념 질문) nonce 가 뭐야 | "nonce 가 뭐야?" | ❌ | 로그인 1번마다 RP 가 만드는 랜덤값. 2번 생성·쿠키 저장 → 4번 /authorize 로 전송 → IdP 가 code 에 묶어 저장(④) → 9번 id_token 안에 그대로 넣음 → 10번 RP 가 쿠키값과 비교. 막는 것: **다른 로그인의 id_token 을 끼워 넣기(재사용)**. state = 7번 callback(URL) 보호, nonce = 10번 id_token 보호 | 2026-10-26 이어서 "nonce 는 서버 간 통신?" → 아님. 갈 때 4번 **브라우저 URL**(front), 올 때 9번 **id_token 안**(back). 비밀값 아님 — 알아도 id_token 을 위조 못 함(서명은 IdP 개인키) / 2026-10-30 ④ 컬럼 만들며 다시 "nonce 가 뭐야?" → 위키 번호로 재설명(2 생성→3·4 URL→5 저장→9 id_token→10 비교). 아직 정착 안 됨, 단계 5 에서 재확인 |
| 4-11 | 2026-10-26 | env 의 dev-user 가 DB 에서 지워졌는데 getCurrentUser 가 env 만 보고 돌려주면 | "없는 사용자라 에러" | △ | 에러는 **FK 가 있을 때만**: ④ code insert 가 FK 위반 → 500. FK 가 없으면 더 나쁨 — **조용히 성공**해서 없는 사용자로 code 발급 → 단계 5 id_token `sub=dev-user` 서명 → RP 는 유령 사용자로 로그인. 대응 ① getCurrentUser 가 DB 조회, 없으면 null(=미로그인) ② ④ 테이블 user_id 에 FK | |
| 4-12 | 2026-10-30 | ④ code 테이블 컬럼 고르기: 8번 /token 에서 ①행 찾기·대조 ②거절 ③9번 id_token 값은 어디서? | "① state 로 대조 ② code_hash ③ 모르겠다" | ❌ | ① state 는 8번에 오지도 않고 DB 에도 없음(6번 callback URL 로 돌려주고 7번에서 RP 가 비교). 행 찾기 = `code_hash`(받은 code 를 해시해서 조회), 대조 = `client_id`·`redirect_uri`·`code_challenge` ② `expires_at`(1분 지남)·`used_at`(이미 씀) ③ 8번 요청엔 없으니 **같은 code 행**에서: `user_id`→sub, `nonce`, `auth_time`. code 행 = 5번에서 저장 → 9번에서 꺼내 확인. "4번 요청 + 로그인 결과"를 9번까지 들고 가는 상자. 검색한 Auth.js `accounts` 스키마는 RP 쪽(9번 토큰 보관)이라 무관 | |
| 4-13 | 2026-10-31 | code 에 nonce 를 왜 같이 저장하나 | "id_token 에 오는 값, 재사용 방지" | △ | 역할은 맞음. 저장 이유가 빠짐: nonce 는 4번 /authorize 에만 오고 8번 /token 에는 안 옴 → code 에 묶어 둬야 9번 id_token 에 넣을 수 있음. 비교는 IdP 가 아니라 **10번 RP** 가 함 | |
| 4-14 | 2026-10-31 | code 에 code_challenge 를 왜 같이 저장하나 | "이 RP 에서 요청 온 게 맞는지 보려고?" | △ | "어느 RP" 는 client_secret 이 증명(2-5). PKCE 는 "code 를 가져온 쪽 = **이번 로그인을 시작한 쪽**" 증명. 8번에 오는 code_verifier 를 S256 해서 저장값과 비교 → code 만 훔친 쪽은 verifier 가 없어 실패. 해시만 URL 에 나가므로 저장해도 안전 | |
| 4-15 | 2026-10-31 | code 만료를 왜 짧게 잡나 | "서버→서버 요청이 아니라 url 에 담겨서 idp 로 오기 때문에?" | △ | URL 노출이 이유인 건 맞음. 방향이 틀림: code 는 7번 **IdP → 브라우저 → RP** 로 URL 에 실려 감(방문 기록·로그·Referer 에 남음). 8번 RP → IdP 는 서버끼리라 안 보임. 그래서 샜을 때 쓸 수 있는 시간을 줄임 | |
| 4-16 | 2026-10-31 | code 만료가 5분이면 정상 사용자에게 문제없나 | "문제없을 것 같다" | △ | 결론은 맞음, 이유가 빠짐: 7번 callback 을 받은 RP 가 **바로** 8번을 호출해 보통 몇 초 안에 끝나고, 사용자가 할 일이 없음. 로그인에 오래 걸려도 code 는 로그인 **뒤에** 발급되므로 5분에 포함되지 않음 | |

### 단계 5 — token

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 5-1 | 2026-11-03 | RP 가 /token 에 보내는 값과 IdP 가 비교하는 대상 | "client_secret, verifier 로 비교" | △ | 보내는 값 5개: client_id·client_secret(Basic), code, redirect_uri, code_verifier. 비교: secret→`client_secret_hash`, code 해시→`code_hash` 로 행 찾기, 행의 client_id↔인증된 client, redirect_uri↔행 값 정확히 일치, S256(verifier)↔`code_challenge`. 4-12 와 같은 "무엇과 비교" 누락 패턴 | |
| 5-2 | 2026-11-03 | 훔친 code 로 /token / 이미 쓴 code 재사용 | "verifier 가 안 된다 / 에러" | △ | 우리는 client_secret_basic 이라 **client 인증에서 먼저** 막힘. PKCE 는 secret 까지 샌 경우의 다음 방어선(2-1, 4-14). 재사용은 `invalid_grant` + 그 code 로 발급한 토큰 폐기 고려 — 재사용 자체가 탈취 신호 | |
| 5-3 | 2026-11-03 | (access_token 형식 고르기) /userinfo 는 어느 서버에 있나 | "RP 에 있다" | ❌ | **IdP(우리 서버)** 에 있다. discovery 의 `userinfo_endpoint` 가 우리 주소. RP 는 access_token 을 들고 IdP 의 /userinfo 를 **부르는 쪽**. 0-3 의 "access_token = RP 가 IdP API 에 내는 출입증"과 같은 이야기. 학습자 첫 생각 "access_token 은 JWT 여야 하지 않나" → 스펙은 형식을 정하지 않음(구글은 opaque) | |
| 5-4 | 2026-11-03 | JWT access_token 은 어떻게 폐기하나 | "유효기간을 짧게?" | △ | 맞는 대응 중 하나(보통 5~15분). 단 짧게 해도 **만료 전까지는 못 막음**. 즉시 막으려면 `jti` 를 DB 폐기 목록에 넣고 검증 때 조회 → 결국 DB 를 봄 = opaque 와 비슷해짐 | |
| 5-5 | 2026-11-03 | `Authorization: Basic ...` 에서 client_id·secret 꺼내기 | "base64 디코딩해서 콜론으로 나눈다" | ✅ | 보충: **첫 번째** `:` 에서 나눈다(secret 에 `:` 가 있을 수 있음). 스펙(RFC 6749 §2.3.1)상 두 값은 base64 전에 form-urlencode 돼 있어 디코딩 후 URL 디코드도 해야 정확 | |
| 5-6 | 2026-11-03 | secret 해시 비교에 `===` 를 쓰면 안 되는 이유 | "멈추는 걸 이용해 유추. 로그인 때 '비밀번호가 틀렸습니다'로 아이디가 맞는 걸 아는 것처럼" | △ | 방향(정보가 새서 유추) 맞음. 비유는 **메시지 차이**(계정 열거), 이건 **응답 시간 차이**(timing attack): 앞 글자가 많이 맞을수록 비교가 늦게 끝남 → 수많은 요청으로 시간을 재서 한 글자씩 맞춤. 둘 다 "응답의 차이로 비밀을 알아내는" 같은 부류. 대응: 끝까지 다 비교하는 상수시간 비교 `crypto.timingSafeEqual`. 우리는 해시끼리 비교라 실제 위험은 작지만 비밀값 비교의 기본 습관 | |
| 5-7 | 2026-11-05 | (코드 작성 중) code 만료를 `createdAt` 으로 계산하나 / `if (authCode.expiresAt)` | "created_at 으로 해야 하나?" | ❌ | 발급 때 이미 `expiresAt = 지금 + TTL` 로 저장 → 검사는 `expiresAt.getTime() <= Date.now()` 비교만. createdAt+300 은 TTL 계산이 두 곳에 생김. `if (expiresAt)` 은 값 존재만 봐서 늘 true → 만료 검사가 안 됨. `getTime()`·`Date.now()` 둘 다 ms 숫자라 크기 비교 (10:05 만료, 10:07 요청 → 만료) | |
| 5-8 | 2026-11-05 | (코드 작성 중) Manager 의 실패 처리 | "return 말고 res.status 처럼 에러를 뿜어야 하지?" | ❌ | Manager 는 HTTP 를 모름 → **이유 문자열 반환**(`code_expired` 등, 로그용으로 자세히). 컨트롤러가 받아 `400 { error: 'invalid_grant' }` 로 통일. 아몬드영은 throw→전역 필터지만 OIDC 는 엔드포인트마다 스펙 에러 모양이 달라 이렇게 함(§3) | |
| 5-9 | 2026-11-05 | (코드 작성 중) /token 의 redirect_uri 비교에 `new Set(authCode.redirectUri)` | "Set 으로 만들고 get 으로?" | ❌ | code 행의 `redirectUri` 는 **문자열 하나**(이번 로그인에 실제로 쓴 값) → `redirectUri !== authCode.redirectUri` 면 끝. 목록(`redirectUris` 배열)은 `oidc_clients` 쪽이고 /authorize 에서 이미 검사. 두 테이블: `oidc_clients` = RP 1개당 행 1개, `oidc_authorization_codes` = **로그인 1번당 행 1개**(shop 하나에 여러 행). 함정: `new Set('https://..')` 은 글자 단위로 쪼개짐. Set 은 `has`, 배열은 `includes` | |
| 5-10 | 2026-11-09 | (완료 질문 1) /token 응답에 `Cache-Control: no-store` 가 없으면 | "이전 값이 받아와질 수 있다 → 아니다, no-store 는 새로고침 시 새로 받아오는 것" | △ | 첫 생각이 더 가까웠음. "새로 받아오기"는 `no-cache`(쓰기 전 서버에 재확인). `no-store` = **어디에도 저장하지 마라**. 없으면 토큰이 든 응답이 브라우저 디스크 캐시·회사 프록시·CDN 에 남아 **다른 사람이 꺼내 쓸 수** 있음(공용 PC, 공유 프록시). 그래서 RFC 6749 §5.1 이 필수로 정함 | |
| 5-11 | 2026-11-09 | (완료 질문 2) `used_at` 기록을 id_token 서명 **뒤로** 미루면 | "모르겠다" | ❌ | 검사 통과 ~ `used_at` 기록 사이가 **틈**. 같은 code 로 두 요청이 거의 동시에 오면 둘 다 "아직 안 씀"으로 통과 → 둘 다 토큰을 받음 = 1회용이 깨짐. 서명(키 복호화·RSA)은 느려서 틈이 더 벌어짐. 그래서 검사 통과 **즉시** `UPDATE … WHERE used_at IS NULL` 로 먼저 차지하고, 진 쪽은 `code_already_used`(④). 우리 코드는 `validateCode` 끝에서 소진 후 서명이라 OK | |
| 5-12 | 2026-11-09 | (완료 질문 3) RP 가 id_token 의 `aud` 를 확인하지 않으면 | "강탈? 다른 RP 가 요청을 가져갈 수 있다?" | △ | "다른 RP" 방향은 맞음, 동작이 흐림. 같은 IdP 에 등록된 **악성 RP(evil)** 가 자기한테 로그인한 철수의 id_token(`aud=evil`, 서명은 진짜)을 받아 **shop 에 내밀면**, shop 은 서명만 보고 통과 → evil 이 **shop 에서 철수로 로그인**. `aud=shop` 확인이 "이건 나한테 발급된 토큰인가"를 막음(0-3 응용 Q3 와 같은 이야기) | |
| 5-13 | 2026-11-11 | (e2e `getCode` 작성 중) code 는 IdP 가 만드나 RP 가 만드나 | "RP 에서 만든 건가?" | ❌ | code 는 **IdP** 가 로그인 확인 후 만들어 302 Location 으로 돌려줌(`issueAuthorizationCode`). RP 가 만드는 건 `code_verifier`/`code_challenge`·`state`·`nonce`. 테스트에서 `getCode` 가 RP·브라우저 역할을 대신해 **받기만** 해서 헷갈림 | |
| 6-1 | 2026-11-14 | (단계 6 Q1) code 만 가로챈 공격자: PKCE 없으면 / 있으면 | "없으면 철수인 척 서버에 요청 가능, 있으면 verifier 로 철수인지 확인" | △ | 방향은 맞음. 정확히는 PKCE 없으면 공격자가 code 를 **/token 에 내고 토큰 교환**(우리는 client_secret 도 필요 → PKCE 는 secret 이 없거나 샌 경우의 추가 방어선). verifier 는 "철수인지"가 아니라 **"/authorize 를 시작한 그 RP 인지"** 확인: verifier 는 RP 서버만 갖고 URL 에 한 번도 안 나옴 → 공격자는 모름 → 4번 테스트처럼 `pkce_mismatch` | |
| 6-2 | 2026-11-14 | (단계 6 Q2, 2-1 복습) `plain` 허용 시 authorize·callback URL 을 다 본 공격자 | "모르겠다" | ❌ | plain 이면 `code_challenge` = verifier **그대로** → /authorize URL 에서 verifier 획득 + callback URL 에서 code 획득 → /token 의 PKCE 검사 통과. S256 이면 URL 엔 **해시만** 있고 되돌릴 수 없어 verifier 를 모름. 그래서 우리는 `code_challenge_method !== 'S256'` 이면 거절(단계 4). 2-1 이후 두 번째 △/❌ → 다음 복습 때 다시 출제 | |
| 7-1 | 2026-11-14 | (단계 7 시작 Q1) id_token 에도 email 이 있는데 왜 /userinfo 를 따로 부르나 | "그러게요?" | ❌ | id_token = **로그인 순간의 스냅샷**(서명돼 고정). /userinfo = **지금 최신 정보**(로그인 후 이름·사진 바뀌어도 반영). 또 id_token 을 작게 유지하고, 나중에 access_token 만 가진 쪽(refresh 후 등)도 정보를 받을 수 있음 | |
| 7-2 | 2026-11-14 | (Q2) /userinfo 에 id_token 을 Bearer 로 보내면 | "모르겠다" | ❌ | 받으면 안 됨. id_token 은 RP 에게 "누가 로그인했나"를 알려주는 **신분증**, API 를 부르는 **출입증**이 아님(0-3 방향). 구분은 헤더 `typ: at+jwt`(단계 5 에서 access_token 에만 넣음) | |
| 7-3 | 2026-11-14 | (Q3) access_token 의 sub 와 /userinfo 응답 sub | "같아야 한다" | ✅ | OIDC Core §5.3.2: RP 는 응답 `sub` 가 id_token `sub` 와 같은지 **반드시** 확인 (다르면 다른 사람 정보로 바꿔치기된 것) | |
| 7-4 | 2026-11-21 | (e2e 18 작성 중) openid 만 요청하면 응답에 무엇이 있어야 하나 | `res.body.openid` 가 있는지 검사 | ❌ | `openid` 는 **scope 이름**이지 claim 이 아님(2026-11-19 "openid 는 claim 에 안 담아도 되지?" 에서 다룬 내용). openid scope 의 대가는 `sub` → `sub` 는 있고 `email`·`name` 은 `toBeUndefined()`. 핵심은 **요청 안 한 정보가 안 나가는지** 확인하는 것 | |
| 8-1 | 2026-11-22 | (단계 8 시작 Q1) 자사 앱만 붙는 IdP 에 동의 화면이 필요한가 | "같은 서비스라 필요 없다" | ✅ | 운영자가 같으면 정보가 회사 밖으로 안 나감. 보충: IdP 전체가 아니라 **client 마다** 정함(자사 앱은 생략, 외부 앱은 물음) → client 에 "동의 생략" 표시 | |
| 8-2 | 2026-11-22 | (Q2) email 허용·profile 거부면 토큰 scope | "email 과 openid 만" | ✅ | 보충: `openid` 는 OIDC 필수라 보통 고를 수 없게 함. 토큰 scope 는 **요청한 것이 아니라 허락받은 것** → 단계 7 `scopeToClaims` 가 자동으로 거름 | |
| 8-3 | 2026-11-22 | (Q3) 동의 저장 조합 | "scope 와 userId 혹은 sub" | △ | **client** 가 빠짐. user+scope 만이면 shop 에 한 동의로 처음 보는 evil-app 도 통과. 동의 = "누가(user) 어느 앱(client)에게 무엇(scope)을" → 키 = **user + client**, 값 = scope. sub 와 userId 는 우리 IdP 에서 같은 값 | |

### 단계 9 — Refresh token & 로그아웃

| # | 날짜 | 질문 | 학습자 답 | 상태 | 핵심 포인트 (정답) | 복습 이력 |
|---|---|---|---|---|---|---|
| 9-1 | 2026-11-26 | `offline_access` 확인을 `scope.includes('offline_access')` 로 하면 | "true 가 나올 수도 있다… 이유는 까먹음" | △ | **문자열** `.includes` 는 부분 일치 → `'my_offline_access_v2'` 같은 scope 도 true. scope 는 공백 구분 **단어 목록**이라 `split(/\s+/)` 로 배열을 만든 뒤 **배열** `.includes`(단어 전체 일치)로 본다. 단계 4 `response_type.includes('code')` 와 같은 실수 패턴. 레포 본보기: manager 의 `openid` 체크 | |
| 9-2 | 2026-11-26 | rotation 할 때 새 토큰의 family_id 는 새로 만드나 물려받나 | "모르겠다" (첫 생성 시점은 "code 교환 때" 로 맞힘) | △ | **물려받는다.** 새로 만들면 A 재사용 시 `WHERE family_id = A의 값` 으로 살아있는 C 를 못 찾음. family = rotation 때만 필요한 "같은 로그인에서 나온 토큰" 이름표. 아몬드영은 같은 목적을 `rotatedFrom`(부모 id 사슬)으로 구현 → 전체 폐기 시 조회 반복. 헷갈린 점: JWKS **키** rotation(서명 키 교체, 전체 영향) vs refresh **토큰** rotation(사용자 토큰 교체, 그 로그인만) | |
| 9-3 | 2026-11-26 | (grant_type=refresh_token 시작 전) A 에게 발급된 refresh token 을 B 가 자기 secret 으로 인증해서 보내면 | "B 가 A 를 흉내 낼 수 있다" | △ | 방향 맞음. B 도 등록된 진짜 client 라 **인증은 통과**. client 비교가 없으면 철수가 **B 에게는 동의한 적 없는** scope 로 access_token 발급 → 단계 8 "동의는 client 마다" 가 깨짐. rotation 으로 새 refresh token 까지 B 가 받아 계속 이어감. 그래서 토큰 행의 `clientId` ≠ 요청 client 면 `invalid_grant`. 단계 5 `client_mismatch` 와 같은 이유 | |
| 9-4 | 2026-12-05 | 쓸 수 없는 refresh token 이 왔을 때 A(만료) vs B(이미 씀) 처리 차이 | "둘 다 로그아웃 처리?" / revoked boolean 으로 B 정확히 못 알아냄 | △ | A 는 정상 수명 끝 → **거절만**. B 는 도난 신호(공격자·정상 client 중 누가 먼저 썼는지 서버는 모름) → **같은 family 전부 폐기**. "로그아웃" 아님: IdP 로그인 세션(쿠키)은 그대로, 그 로그인에서 나온 refresh token 계열만 죽인다. boolean 은 rotation/계열 폐기/철회를 구분 못 함 → 동작은 맞지만(이미 죽은 계열 재폐기는 무해) 로그로 "재사용 공격" 을 정확히 못 남김 | |
| 9-5 | 2026-12-05 | `post_logout_redirect_uri` 를 등록값 정확 일치로 안 보면 | "CSRF, 사용자인 척 납치" | ❌ | **오픈 리다이렉트**. 공격자가 `우리IdP/end_session?post_logout_redirect_uri=https://evil.com` 링크를 뿌림 → 주소는 믿을 만한 우리 도메인 → 로그아웃 후 evil.com 의 가짜 "다시 로그인" 화면으로 → 비밀번호 탈취(피싱). 단계 4 `redirect_uri` 정확 일치와 같은 이유. CSRF 는 "남의 이름으로 요청 위조"(8-x), 여기 핵심은 "우리 도메인을 징검다리로 악성 사이트로 보냄" | |
| 9-6 | 2026-12-05 | `id_token_hint` 없이 아무나 logout 주소를 부를 수 있으면 | "다른 사이트가 부를 수 있다" | △ | 방향 맞음. 결과는 **강제 로그아웃(logout CSRF)**: 악성 페이지가 `<img src="우리IdP/end_session">` 만 심어도 사용자가 몰래 로그아웃됨. 또 hint 가 없으면 IdP 는 **어느 client 의 요청인지** 몰라서 post_logout_redirect_uri 를 어느 등록 목록과 비교할지 정할 수 없음 → 스펙: hint 없으면 사용자에게 "정말 로그아웃?" 확인을 받아야 함(SHOULD) | |
| 9-7 | 2026-12-05 | 만료된 `id_token_hint` 를 받아줄까 | "거절. 만료됐고 본인이 아닐 테니" | ❌ | **받아준다**(스펙 SHOULD: exp 가 지나도 우리가 발급한 토큰이면 수락). hint 는 **인증이 아니라 식별** — "어느 client·누구의 로그인인지" 알려주는 쪽지. 서명만 맞으면 우리가 발급한 게 확실하므로 `aud`·`sub` 를 믿을 수 있음. id_token 은 원래 로그인 직후 한 번 쓰는 짧은 토큰이라, 만료를 거절하면 사실상 모든 로그아웃이 실패 → 사용자는 IdP 세션이 남은 채 "로그아웃됐다" 착각(더 위험). 악용해도 최악은 "로그아웃당함" 뿐이고, `sub` ≠ 현재 세션 사용자면 무시. 대조: `/userinfo` 의 access_token 은 **권한 증명**이라 만료 거절(단계 7) | |
| 9-8 | 2026-12-05 | 로그아웃 시 IdP 가 지울 것: (a) 세션 쿠키만 vs (b) + refresh token 폐기(그 client / 전부) | "(b), back-channel 이 아니라서 그 client 만" | △ | back-channel 은 다른 RP 에 **알리는** 기능이라 폐기 범위와 무관. "그 client 만" 의 근거는 동의가 client 마다라서. 업계 표준은 (a): Back-Channel Logout §2.7 "offline_access 로 발급된 refresh token 은 보통 폐기하지 않는다(SHOULD NOT)", RP-Initiated Logout 은 토큰 폐기를 아예 말하지 않음. Keycloak·node-oidc-provider·Logto·Auth0·Okta 모두 logout ≠ 토큰 폐기, 폐기는 RP 가 `/revoke`(RFC 7009) 로 따로. 아몬드영은 1st party 일괄 로그아웃이라 사용자 토큰 전부 폐기(표준 이탈). 헷갈린 점: **RP 자체 refresh token ≠ IdP refresh token** — 로그인 후 자체 JWT 만 쓰는 RP(clip 형)는 IdP refresh token 이 필요 없으니 `offline_access` 를 요청하지 말 것 | |
| L-5 | 2026-12-05 | 로그인 후 `/authorize` 복귀에 동의 화면처럼 서명된 URL 이 필요한가 | "필요. 조작돼서 로그인 후 해커 사이트로 끌려갈 수 있음" | △ | 위험(오픈 리다이렉트)은 맞음. 하지만 막는 건 서명이 아니라 **`return_to` 주소 검사**. 파라미터 조작은 `/authorize` 가 다시 검증(redirect_uri 등록값)해서 걸림. 등록된 악성 client 로 바꾸는 건 공격자가 그냥 `/authorize` 링크를 보내도 같은 결과라 서명이 줄여주는 게 없음. 규칙: **받은 값으로 직접 행동(저장·발급)하면 서명, 검증 관문으로 다시 보내기만 하면 주소 검사** | |

## 10. 참고 스펙

- OpenID Connect Core 1.0 — https://openid.net/specs/openid-connect-core-1_0.html
- OpenID Connect Discovery 1.0 — https://openid.net/specs/openid-connect-discovery-1_0.html
- OIDC RP-Initiated Logout 1.0 — https://openid.net/specs/openid-connect-rpinitiated-1_0.html
- RFC 6749 OAuth 2.0 — https://datatracker.ietf.org/doc/html/rfc6749
- RFC 7636 PKCE — https://datatracker.ietf.org/doc/html/rfc7636
- RFC 7517 JWK — https://datatracker.ietf.org/doc/html/rfc7517
- RFC 9700 OAuth 2.0 Security BCP — https://datatracker.ietf.org/doc/html/rfc9700
