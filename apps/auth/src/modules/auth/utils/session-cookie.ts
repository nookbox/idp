import type { Request } from 'express';
import { SESSION_COOKIE } from '../constants/auth.constants';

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
