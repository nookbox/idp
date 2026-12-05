// IdP 로그인 세션 쿠키 이름
export const SESSION_COOKIE = 'idp_session';

const DAY_MS = 24 * 60 * 60 * 1000;

// 안 쓰면 7일 뒤 만료 (쓰면 연장, sliding). DB expires_at 으로 판단
export const SESSION_IDLE_TTL_MS = 7 * DAY_MS;

// 써도 로그인(auth_time) 후 30일이면 만료 (절대 상한). 쿠키 수명도 이 값
export const SESSION_ABSOLUTE_TTL_MS = 30 * DAY_MS;

// 마지막 연장 후 이만큼 지났을 때만 연장 UPDATE (매 요청 쓰기 방지, better-auth updateAge 와 같음)
export const SESSION_EXTEND_AFTER_MS = DAY_MS;

// 이메일 없음·비밀번호 틀림을 구분하지 않는다 (가입 여부 노출 방지)
export const LOGIN_FAILED_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다';

// --- 이메일 인증 OTP (SPEC §2 "이메일 인증/OTP — 2026-12-06 학습자 결정") ---

// 코드 유효 시간 = mailer 의 OTP_EXPIRES_IN_SECONDS (메일 문구와 같은 값)
// 한 코드로 확인할 수 있는 횟수. 넘으면 그 코드는 못 씀 (재전송해야 함)
export const OTP_MAX_ATTEMPTS = 5;

// 재전송 쿨다운 (web use-cooldown.ts 와 같은 값)
export const OTP_RESEND_COOLDOWN_MS = 60_000;

// 이메일당 하루(24시간 rolling) 발송 상한. 발송 실패는 안 센다
export const OTP_DAILY_SEND_LIMIT = 5;
export const OTP_DAILY_WINDOW_MS = DAY_MS;

// 발송 API(가입·재전송) IP 별 상한: 분당 5회
export const OTP_SEND_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

// 틀림·만료·5회 초과·다른 용도 코드를 구분하지 않는 응답 (이유는 로그에만)
export const OTP_INVALID_MESSAGE = '인증 코드가 올바르지 않거나 만료되었습니다';
