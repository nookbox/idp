import { Session, User } from '@/database/schema';

/** 세션 쿠키로 찾은 "지금 로그인한 사람". oidc 모듈(/authorize·동의 API)도 이 모양으로 받는다 */
export type CurrentSession = { user: User; session: Session };

/**
 * 로그인 성공 때 새로 만든 세션. token 은 쿠키에 넣을 원문(DB 엔 해시만).
 * cookieExpiresAt = 로그인 후 30일(절대 상한). 미사용 7일은 DB expires_at 이 판단해서 쿠키를 다시 안 구워도 됨
 */
export type IssuedSession = { token: string; cookieExpiresAt: Date };

/**
 * 가입 결과. created = 새 계정(세션 발급됨), recovery = 미인증 계정 되찾기(코드만 발송, 세션 없음).
 * emailSent = 인증 코드 메일 발송 성공 여부 (실패해도 가입은 성공, web 이 "발송 실패, 재전송" 표시)
 */
export type SignupResult =
  | { status: 'created'; emailSent: boolean; session: IssuedSession }
  | { status: 'recovery'; emailSent: boolean };

/** GET /api/auth/me 응답 */
export type Me = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
};
