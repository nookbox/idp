import { env } from '@/config/oidc-config';
import type { CookieOptions, Request, Response } from 'express';
import { SESSION_COOKIE } from '../constants/auth.constants';
import { IssuedSession } from '../types/auth.types';

// Secure 를 끄는 건 로컬 개발(http://localhost)뿐. 그 밖의 http issuer 에서도 Secure 를 붙인다
// (Safari 등은 http://localhost 에서 Secure 쿠키를 저장하지 않아 개발 때만 예외)
const issuerHost = new URL(env.OIDC_ISSUER).hostname;
const SECURE_COOKIE = !['localhost', '127.0.0.1'].includes(issuerHost);

// 굽기·지우기가 같은 속성이어야 브라우저가 같은 쿠키로 보고 지운다
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: SECURE_COOKIE,
  path: '/',
};

export function setSessionCookie(res: Response, issued: IssuedSession) {
  res.cookie(SESSION_COOKIE, issued.token, {
    ...COOKIE_OPTIONS,
    expires: issued.cookieExpiresAt,
  });
}

// 로그아웃 (POST /api/auth/logout, end_session)
export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS);
}

// Cookie 헤더에서 세션 토큰 원문 꺼내기 (cookie-parser 없이 이 쿠키 하나만).
// 같은 이름이 둘 이상이면 미로그인 취급: 형제 서브도메인이 Domain=상위도메인 으로
// 심은 쿠키(cookie tossing)가 진짜 쿠키를 가리는 걸 막는다
export function readSessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;

  const values: string[] = [];
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === SESSION_COOKIE) {
      values.push(part.slice(idx + 1).trim());
    }
  }
  return values.length === 1 && values[0] ? values[0] : undefined;
}
