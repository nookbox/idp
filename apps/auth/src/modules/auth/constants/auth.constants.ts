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
