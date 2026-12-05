import { Session, User } from '@/database/schema';

/** 세션 쿠키로 찾은 "지금 로그인한 사람". oidc 모듈(/authorize·동의 API)도 이 모양으로 받는다 */
export type CurrentSession = { user: User; session: Session };

/**
 * 로그인 성공 때 새로 만든 세션. token 은 쿠키에 넣을 원문(DB 엔 해시만).
 * cookieExpiresAt = 로그인 후 30일(절대 상한). 미사용 7일은 DB expires_at 이 판단해서 쿠키를 다시 안 구워도 됨
 */
export type IssuedSession = { token: string; cookieExpiresAt: Date };
