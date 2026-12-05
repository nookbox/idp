import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottleBucket } from '@/common/throttler/throttle-bucket.decorator';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { OTP_SEND_THROTTLE } from '../constants/auth.constants';
import { LoginBodyDto } from '../dto/login.dto';
import { RecoveryConfirmBodyDto } from '../dto/recovery-confirm.dto';
import { SignupBodyDto } from '../dto/signup.dto';
import { ConfirmEmailVerificationBodyDto } from '../dto/verify-email.dto';
import { WebOriginGuard } from '../guards/web-origin.guard';
import { AuthService } from '../services/auth.service';
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from '../utils/session-cookie';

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

  // 세션 폐기 + 쿠키 삭제. 세션이 없어도 204 (멱등)
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(readSessionToken(req));
    clearSessionCookie(res);
  }

  // 지금 로그인한 사람 (없으면 401). GET 이라 WebOriginGuard 는 통과시킨다
  @Get('me')
  me(@Req() req: Request) {
    return this.authService.me(readSessionToken(req));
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
