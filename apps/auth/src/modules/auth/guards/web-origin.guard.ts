import { env } from '@/config/oidc-config';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

// 읽기만 하는 요청 (아무것도 바꾸지 않음 → CSRF 로 얻을 게 없다. 남의 사이트가 응답을 읽는 건 CORS 가 막음)
const SAFE_METHODS = ['GET', 'HEAD'];

// CSRF: 쿠키를 만들거나 쓰는 POST 는 우리 web 에서 온 요청만 받는다.
// 로그인 CSRF(공격자 계정으로 로그인시키기)도 이걸로 막는다. Origin 이 없으면 거절
@Injectable()
export class WebOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.includes(req.method)) return true;
    if (req.headers.origin !== new URL(env.WEB_URL).origin) {
      throw new ForbiddenException('허용되지 않은 출처입니다');
    }
    return true;
  }
}
