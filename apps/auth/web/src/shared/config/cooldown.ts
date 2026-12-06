/** 재전송 대기 시간(초). 서버 OTP_RESEND_COOLDOWN_MS(60초)와 같은 값 */
export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * 쿨다운 만료 시각을 담는 localStorage 키 (useCooldown).
 * 가입 화면이 코드를 보낸 직전에 해당 화면 쿨다운을 미리 시작하므로 여기(shared)에 둔다.
 * 화면마다 달라야 한다 — 같이 쓰면 한쪽 쿨다운이 다른 쪽 버튼까지 잠근다.
 */
export const VERIFY_EMAIL_COOLDOWN_KEY = 'auth:verify-email-cooldown-until';
export const RECOVERY_COOLDOWN_KEY = 'auth:recovery-cooldown-until';
