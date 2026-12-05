import { env } from '@/config/oidc-config';
import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottleBucket } from '@/common/throttler/throttle-bucket.decorator';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  OTP_SEND_THROTTLE,
  SESSION_COOKIE,
} from '../constants/auth.constants';
import { LoginBodyDto } from '../dto/login.dto';
import { RecoveryConfirmBodyDto } from '../dto/recovery-confirm.dto';
import { SignupBodyDto } from '../dto/signup.dto';
import { ConfirmEmailVerificationBodyDto } from '../dto/verify-email.dto';
import { WebOriginGuard } from '../guards/web-origin.guard';
import { AuthService } from '../services/auth.service';
import { IssuedSession } from '../types/auth.types';
import { readSessionToken } from '../utils/session-cookie';

// Secure 를 끄는 건 로컬 개발(http://localhost)뿐. 그 밖의 http issuer 에서도 Secure 를 붙인다
// (Safari 등은 http://localhost 에서 Secure 쿠키를 저장하지 않아 개발 때만 예외)
const issuerHost = new URL(env.OIDC_ISSUER).hostname;
const SECURE_COOKIE = !['localhost', '127.0.0.1'].includes(issuerHost);

function setSessionCookie(res: Response, issued: IssuedSession) {
  res.cookie(SESSION_COOKIE, issued.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: SECURE_COOKIE,
    path: '/',
    expires: issued.cookieExpiresAt,
  });
}

@Controller('auth')
@UseGuards(WebOriginGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // 메일을 보내는 API 라 IP 별 분당 5회 (재전송과 합쳐서)
  @Post('signup')
  @Throttle(OTP_SEND_THROTTLE)
  @ThrottleBucket('otp-send')
  async signup(
    @Body() body: SignupBodyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.signup(body);
    if (result.status === 'created') setSessionCookie(res, result.session);
    return { status: result.status, emailSent: result.emailSent };
  }

  @Post('login')
  @HttpCode(204)
  async login(
    @Body() body: LoginBodyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    setSessionCookie(res, await this.authService.login(body));
  }

  // [재전송] / [인증하기] — 로그인한 사용자
  @Post('email-verification/send')
  @HttpCode(200)
  @Throttle(OTP_SEND_THROTTLE)
  @ThrottleBucket('otp-send')
  sendEmailVerification(@Req() req: Request) {
    return this.authService.sendEmailVerification(readSessionToken(req));
  }

  @Post('email-verification/confirm')
  @HttpCode(204)
  async confirmEmailVerification(
    @Req() req: Request,
    @Body() body: ConfirmEmailVerificationBodyDto,
  ) {
    await this.authService.confirmEmailVerification(
      readSessionToken(req),
      body.code,
    );
  }

  // 되찾기 확인 (세션 없음) → 새 세션
  @Post('recovery/confirm')
  @HttpCode(204)
  async recoveryConfirm(
    @Body() body: RecoveryConfirmBodyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    setSessionCookie(res, await this.authService.recoveryConfirm(body));
  }
}
