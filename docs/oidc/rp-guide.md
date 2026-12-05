# RP 구현 가이드 (다른 레포용 참고)

> 2026-10-15 결정: **이 레포는 IdP 에만 집중한다. 테스트 RP 도 만들지 않는다.**
> 실제 RP 는 별도 레포에서 만든다. 이 문서는 그때 쓸 RP 쪽 과제 메모다.
> (한때 `apps/rp/server.mjs` 로 테스트 RP 를 만들었다가 삭제함. 아래 '구현' 절은 그 기록이자 참고용 설계)

IdP 는 아직 없다. 이번에는 **RP 쪽의 1~4번, 그리고 7번 state 비교까지**만 만든다.
(위키 그림에서 주황색 RP 서버 부분)

이 테스트 RP 에 나중 단계에서 추가할 일 (IdP 쪽이 준비되면):
- [ ] discovery 문서(`/.well-known/openid-configuration`)에서 엔드포인트 읽기 (하드코딩 금지)
- [ ] code 교환: `POST /token` 에 code, redirect_uri, code_verifier, Basic 인증
- [ ] id_token 검증: JWKS 서명, **alg RS256 고정**, `iss`(설정값과 정확히 일치), `aud`, `exp`, `nonce`. **id_token 이 없으면 실패**
- [ ] `sub`(+iss) 로 회원 찾기/생성 → RP 자체 세션 쿠키 발급

## 참고: 삭제된 테스트 RP 설계 (2026-10-15)

학습자 요청으로 테스트 RP 는 멘토가 만들었다. 학습 대상은 IdP 이고, RP 는 IdP 를 눌러보는 도구다.

- 파일: **`apps/rp/server.mjs`** 하나. 의존성 없음(Node 기본 모듈 `node:http`, `node:crypto` 만 사용). Next.js 아님
- 실행: `node apps/rp/server.mjs` → http://localhost:4000
- 설정은 기본값이 들어 있어서 `.env` 없이 바로 돈다. 바꾸고 싶으면 환경변수로:
  `OIDC_ISSUER`(기본 `http://localhost:3011/api/oidc`), `OIDC_CLIENT_ID`(기본 `shop`), `OIDC_REDIRECT_URI`, `PORT`
- 쿠키 이름은 `rp_state`, `rp_nonce`, `rp_verifier`. localhost 에서 IdP 쿠키와 섞이지 않게 접두어를 붙였다 (쿠키는 포트를 구분하지 않는다)

| 경로 | 하는 일 | 그림 번호 |
|---|---|---|
| `GET /` | 로그인 링크 | ① |
| `GET /login` | state·nonce·verifier 생성 → 쿠키 저장 → challenge 계산 → IdP `/authorize` 로 302 | ②③ |
| `GET /callback` | IdP 에러면 표시. URL state ↔ 쿠키 state 비교, 다르거나 없으면 400. 통과하면 state 쿠키 삭제 후 code 표시 | ⑦ |

체크리스트 (모두 구현됨):
- [x] state 랜덤 생성, 쿠키 저장, callback 에서 비교·불일치 거부
- [x] code_verifier(43자) 생성, `code_challenge = BASE64URL(SHA256(verifier))`, `S256`
- [x] 쿠키 `HttpOnly`, `SameSite=Lax`, 10분 만료
- [x] verifier 는 URL 에 넣지 않음
- [x] 다 쓴 state 쿠키 삭제, nonce·verifier 는 단계 5 용으로 유지
- [x] nonce 도 미리 생성 (단계 5 에서 id_token 의 nonce 와 비교)

## 완료 확인 방법

0. `node apps/rp/server.mjs` 실행 후 http://localhost:4000 접속
1. 버튼 클릭 → 주소창이 `localhost:3011/api/oidc/authorize?...` 로 바뀜 (404 정상). **파라미터 8개**(nonce 포함) 확인
2. 개발자 도구 → Application → Cookies 에서 state, verifier 쿠키 확인
3. `localhost:4000/callback?code=test&state=틀린값` → **거부**
4. 쿠키의 state 값으로 `?state=그값` → **통과**
5. 같은 주소 한 번 더 → 쿠키를 지웠으니 **거부**

## 만들면서 생각해볼 질문

- 쿠키를 왜 `httpOnly` 로 할까?
- state 쿠키를 왜 다 쓰자마자 지울까?

> 내 답:
>
> -
> -

## 리뷰 기록

> 학습자가 "단계 1 다 했어"라고 하면 멘토가 여기에 날짜별로 지적·잘한 점·수정 여부를 기록한다.

- 2026-10-15: 멘토 구현. curl 로 확인 — `/login` 302 + 쿠키 3개 + URL 에 verifier 없음 ✅, 틀린 state 400 ✅, 맞는 state 200 + state 쿠키 삭제 ✅, 재사용 400 ✅, IdP error 파라미터 400 ✅

## RP 세션 설계 메모 (2026-12-05 토론)

- IdP 는 로그인 때 **신원 보증**(서명된 id_token, `sub`)만 한다. RP 는 `sub`(+iss) 로 회원을 찾거나 만들고(email 기준 아님) **자체 세션**을 만든다
- 자체 세션 방식: 웹 RP 는 **서버 세션**(쿠키엔 세션 id, 세션 테이블)이 가장 단순. access JWT + refresh(랜덤, 해시 저장, rotation) 는 모바일·별도 API 서버일 때. JWT 하나만 쿠키에 두면 만료 전에 못 끊음
- 로그아웃: 자체 세션 삭제 **+ IdP `end_session` 호출**(안 하면 IdP 세션이 남아 다시 로그인 누르면 비밀번호 없이 통과 — 공용 PC 문제)
- **IdP 는 자기가 발급한 토큰만 끊는다.** IdP 에서 사용자를 밴해도 RP 자체 세션은 RP 만료까지 산다.
- **2026-12-05 결정: RP 는 갱신 때 IdP 에 확인하지 않는다**(소셜 로그인 국룰 — 로그인 후 독립). IdP 통밴을 RP 에 즉시 반영해야 하면 **Back-Channel Logout**(IdP → RP 서버 push, 표준 해법)을 IdP 에 추가한다. 참고로 가능한 방법들:
  - (안 씀) RP 가 `offline_access` 로 IdP refresh token 을 받아 두고, **자체 세션 갱신 때 IdP 에 refresh 해서 확인**(거절이면 RP 세션 종료) → 이때 로그아웃 시 IdP `/revoke` 도 호출
  - (필요해지면) Back-Channel Logout(IdP 가 RP 서버에 직접 통보, 현재 IdP 범위 밖)
  - 반영할 필요가 없으면 `offline_access` 를 요청하지 말 것(쓰지 않을 토큰을 받지 않기)
- 서비스 단위 밴(그 RP 에서만 정지)은 RP 자체 관리 화면·테이블의 일

## 회원 식별 + `email_verified` 규칙 (2026-12-06, 단계 9 조각 ⑤)

IdP 는 가입 직후 **이메일 미인증 상태로도 로그인을 허용**한다(SPEC §2 "이메일 인증/OTP" 게이트 (b)). 그래서 RP 는 다음을 지킨다 (OIDC Core §5.7):

- **회원은 `sub`(+`iss`) 로만 식별한다.** `email` 로 찾거나 묶지 않는다. 이메일은 바뀔 수 있고, 미인증 이메일은 아무나 입력한 값일 수 있다
- **`email_verified: false` 면** 그 이메일을 믿는 기능 금지: 이메일로 기존 계정 연결(다른 로그인 수단과 병합), 결제·주문 알림 등 민감한 메일 발송, 이메일 기반 권한 부여
- `email_verified` 는 id_token·userinfo 에 실린다. 로그인할 때마다 최신 값으로 갱신한다 (사용자가 나중에 IdP 에서 인증하면 `true` 로 바뀜)
- 같은 `sub` 의 비밀번호·이름이 바뀔 수 있다: 미인증 계정은 **이메일 주인이 되찾을 수 있다**(같은 이메일로 다시 가입 → 코드 확인 → 같은 `sub` 유지). 이때 IdP 는 그 사용자의 IdP 세션·refresh token 을 전부 폐기하지만 **RP 자체 세션은 RP 몫** — 미인증 상태로 만든 RP 데이터는 선점자가 만든 것일 수 있다
