import { UnauthorizedError } from '@/common/errors/domain.error';
import { Injectable } from '@nestjs/common';
import {
  normalizeEmail,
  UsersManager,
} from '../../users/managers/users.manager';
import { UsersReader } from '../../users/readers/users.reader';
import { LoginBodyDto } from '../dto/login.dto';
import { RecoveryConfirmBodyDto } from '../dto/recovery-confirm.dto';
import { SignupBodyDto } from '../dto/signup.dto';
import { AuthManager } from '../managers/auth.manager';
import { EmailVerificationManager } from '../managers/email-verification.manager';
import { SessionManager } from '../managers/session.manager';
import { IssuedSession, Me, SignupResult } from '../types/auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly authManager: AuthManager,
    private readonly usersManager: UsersManager,
    private readonly usersReader: UsersReader,
    private readonly sessionManager: SessionManager,
    private readonly emailVerificationManager: EmailVerificationManager,
  ) {}

  // 새 이메일: 계정 + 세션 + 인증 코드 발송 (미인증이어도 로그인 상태, SPEC 게이트 (b))
  // 미인증·비밀번호 없는 계정의 이메일: 409 대신 되찾기 코드만 발송 (세션 없음, 확인은 recoveryConfirm)
  async signup(body: SignupBodyDto): Promise<SignupResult> {
    const email = normalizeEmail(body.email);
    const existing = await this.usersReader.getUserByEmail(email);
    if (existing && this.emailVerificationManager.canRecover(existing)) {
      const emailSent = await this.emailVerificationManager.send(
        existing,
        'recover',
      );
      return { status: 'recovery', emailSent };
    }

    const passwordHash = await this.authManager.hashPassword(body.password);
    const created = await this.usersManager.createUser({
      name: body.name.trim(),
      email,
      passwordHash,
    });
    const session = await this.authManager.createSession(created.id);
    const emailSent = await this.emailVerificationManager.send(
      created,
      'verify',
    );
    return { status: 'created', emailSent, session };
  }

  async login(body: LoginBodyDto): Promise<IssuedSession> {
    const found = await this.authManager.verifyCredentials(
      normalizeEmail(body.email),
      body.password,
    );
    return this.authManager.createLoginSession(found);
  }

  // [재전송] / 계정 화면 [인증하기]
  async sendEmailVerification(token: string | undefined) {
    const { user } = await this.requireSession(token);
    const emailSent =
      await this.emailVerificationManager.sendVerification(user);
    return { emailSent };
  }

  async confirmEmailVerification(token: string | undefined, code: string) {
    const { user } = await this.requireSession(token);
    await this.emailVerificationManager.confirmVerification(user, code);
  }

  // 되찾기 확인 → 새 세션 (기존 세션·refresh token 은 전부 폐기됨)
  async recoveryConfirm(body: RecoveryConfirmBodyDto): Promise<IssuedSession> {
    const found = await this.usersReader.getUserByEmail(
      normalizeEmail(body.email),
    );
    const codeHash = await this.emailVerificationManager.checkRecoveryCode(
      found,
      body.code,
    );
    const passwordHash = await this.authManager.hashPassword(body.password);
    await this.emailVerificationManager.completeRecovery(
      found!,
      codeHash,
      passwordHash,
      body.name.trim(),
    );
    return this.authManager.createSession(found!.id);
  }

  // 로그아웃: 세션 없어도 성공 (멱등)
  logout(token: string | undefined) {
    return this.sessionManager.revoke(token);
  }

  // web 이 "누가 로그인했나"·미인증 뱃지를 보여줄 때
  async me(token: string | undefined): Promise<Me> {
    const { user } = await this.requireSession(token);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
    };
  }

  private async requireSession(token: string | undefined) {
    const current = await this.sessionManager.authenticate(token);
    if (!current) throw new UnauthorizedError('로그인이 필요합니다');
    return current;
  }
}
