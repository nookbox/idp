import { env } from '@/config/oidc-config';
import {
  Body,
  Controller,
  HttpCode,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { SESSION_COOKIE } from '../constants/auth.constants';
import { LoginBodyDto } from '../dto/login.dto';
import { SignupBodyDto } from '../dto/signup.dto';
import { WebOriginGuard } from '../guards/web-origin.guard';
import { AuthService } from '../services/auth.service';

// Secure 를 끄는 건 로컬 개발(http://localhost)뿐. 그 밖의 http issuer 에서도 Secure 를 붙인다
// (Safari 등은 http://localhost 에서 Secure 쿠키를 저장하지 않아 개발 때만 예외)
const issuerHost = new URL(env.OIDC_ISSUER).hostname;
const SECURE_COOKIE = !['localhost', '127.0.0.1'].includes(issuerHost);

@Controller('auth')
@UseGuards(WebOriginGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  signup(@Body() body: SignupBodyDto) {
    return this.authService.signup(body);
  }

  @Post('login')
  @HttpCode(204)
  async login(
    @Body() body: LoginBodyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, cookieExpiresAt } = await this.authService.login(body);

    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: SECURE_COOKIE,
      path: '/',
      expires: cookieExpiresAt,
    });
  }
}
