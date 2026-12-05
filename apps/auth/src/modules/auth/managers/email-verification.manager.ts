import {
  ConflictError,
  TooManyRequestsError,
  ValidationError,
} from '@/common/errors/domain.error';
import { DATABASE, type Database } from '@/database/database.types';
import { User } from '@/database/schema';
import { OTP_EXPIRES_IN_SECONDS } from '@/lib/mailer';
import { Inject, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  OTP_DAILY_SEND_LIMIT,
  OTP_DAILY_WINDOW_MS,
  OTP_INVALID_MESSAGE,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
} from '../constants/auth.constants';
import { UsersManager } from '../../users/managers/users.manager';
import { OtpMailer } from '../mailers/otp.mailer';
import {
  EmailVerificationsRepository,
  type OtpPurpose,
} from '../repositories/email-verifications.repository';
import { SessionsRepository } from '../repositories/sessions.repository';
import { maskEmail } from '../utils/mask-email';

// 코드 해시: sha256. 6자리라 해시만으로는 못 막지만 진짜 방어는 10분 만료 + 5회 제한 (SPEC 결정)
function hashCode(code: string) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

// 이메일 인증 OTP: 발송(쿨다운·하루 상한) / 코드 확인(만료·5회) / 인증 완료·되찾기
// ⚠️ 원문 코드는 로그에 남기지 않는다
@Injectable()
export class EmailVerificationManager {
  private readonly logger = new Logger(EmailVerificationManager.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database, // 트랜잭션 시작용 (쿼리는 각 repository)
    private readonly repo: EmailVerificationsRepository,
    private readonly sessionsRepository: SessionsRepository,
    private readonly usersManager: UsersManager,
    private readonly mailer: OtpMailer,
  ) {}

  // 되찾기 대상: 미인증이거나 비밀번호가 없는(better-auth 예전·소셜 전용) 계정.
  // 인증되고 비밀번호도 있는 계정은 가입 409 그대로
  canRecover(found: User): boolean {
    return !found.emailVerified || !found.passwordHash;
  }

  // 새 코드 발송. 쿨다운·하루 상한에 걸리면 429. 메일 발송 실패는 false (횟수에서 뺌)
  async send(target: User, purpose: OtpPurpose): Promise<boolean> {
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const now = new Date();
    const who = `user=${target.id} to=${maskEmail(target.email)} purpose=${purpose}`;

    const claimed = await this.repo.claimSend({
      userId: target.id,
      purpose,
      codeHash: hashCode(code),
      expiresAt: new Date(now.getTime() + OTP_EXPIRES_IN_SECONDS * 1000),
      now,
      cooldownEdge: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS),
      windowEdge: new Date(now.getTime() - OTP_DAILY_WINDOW_MS),
      dailyLimit: OTP_DAILY_SEND_LIMIT,
    });

    if (!claimed) {
      const daily = await this.isDailyLimited(target.id, now);
      this.logger.warn(
        `인증 메일 발송 제한 (${daily ? '하루 상한' : '쿨다운'}) ${who}`,
      );
      // 쿨다운·하루 상한 구분 없이 같은 문구 (언제 풀리는지 알려 주지 않는다. 구분은 로그에만)
      throw new TooManyRequestsError('잠시 후 다시 시도해 주세요');
    }

    // 성공·실패 로그(Resend 에러 이름 포함)는 mailer 가 남긴다
    const result = await this.mailer.send({
      email: target.email,
      otp: code,
      purpose: 'email-verification',
      userName: target.name,
      context: who,
    });
    if (!result.ok) {
      await this.repo.releaseSend(target.id, claimed.codeHash!, now);
      return false;
    }
    return true;
  }

  // 로그인한 사용자에게 인증 코드 (재)발송
  sendVerification(target: User): Promise<boolean> {
    if (target.emailVerified) {
      throw new ConflictError('이미 인증된 이메일입니다');
    }
    return this.send(target, 'verify');
  }

  // 로그인한 사용자의 이메일 인증
  async confirmVerification(target: User, code: string): Promise<void> {
    if (target.emailVerified) {
      throw new ConflictError('이미 인증된 이메일입니다');
    }
    const codeHash = await this.checkCode(target, 'verify', code);

    // 코드 소비 + 인증 표시를 한 트랜잭션으로
    const done = await this.db.transaction(async (tx) => {
      if (!(await this.repo.consumeCode(target.id, codeHash, tx))) return false;
      await this.usersManager.markEmailVerified(target.id, tx);
      return true;
    });
    if (!done) this.fail(target, 'verify', '동시에 이미 사용됨');
    this.logger.log(`이메일 인증 완료 user=${target.id}`);
  }

  // 되찾기 코드 확인. 대상이 아니거나(없음·인증+비밀번호 있음) 코드가 틀리면 같은 400. 맞으면 코드 해시
  async checkRecoveryCode(found: User | null, code: string): Promise<string> {
    if (!found || !this.canRecover(found)) {
      this.logger.log(
        `되찾기 확인 실패 (대상 아님) ${found ? `user=${found.id}` : '없는 이메일'}`,
      );
      throw new ValidationError(OTP_INVALID_MESSAGE);
    }
    return this.checkCode(found, 'recover', code);
  }

  // 되찾기 완료: 같은 sub 유지, 비밀번호·이름 교체, 인증, 세션·refresh token 전부 폐기
  async completeRecovery(
    target: User,
    codeHash: string,
    passwordHash: string,
    name: string,
  ): Promise<void> {
    const now = new Date();
    // 한 트랜잭션: 코드 소비 → user 교체 → 세션·refresh token·미사용 code 폐기.
    // user UPDATE 가 세션 폐기보다 먼저라야 한다: 행 잠금을 잡아서 동시 로그인(FOR SHARE)이 기다렸다 새 비밀번호를 보게
    const revoked = await this.db.transaction(async (tx) => {
      if (!(await this.repo.consumeCode(target.id, codeHash, tx))) return null;
      await this.usersManager.replaceCredentials(
        target.id,
        { passwordHash, name },
        tx,
      );
      return {
        revokedSessions: await this.sessionsRepository.revokeAllForUser(
          target.id,
          now,
          tx,
        ),
        revokedRefreshTokens: await this.repo.revokeRefreshTokensForUser(
          target.id,
          tx,
        ),
        deletedCodes: await this.repo.deleteUnusedAuthorizationCodes(
          target.id,
          tx,
        ),
      };
    });
    if (!revoked) this.fail(target, 'recover', '동시에 이미 사용됨');

    this.logger.warn(
      `계정 되찾기 완료 user=${target.id} to=${maskEmail(target.email)} 폐기 세션=${revoked.revokedSessions} refresh=${revoked.revokedRefreshTokens} code=${revoked.deletedCodes}`,
    );
  }

  // 시도 한 번 쓰고(5회 제한) 해시 비교. 실패 이유는 로그에만, 응답은 하나
  private async checkCode(
    target: User,
    purpose: OtpPurpose,
    code: string,
  ): Promise<string> {
    const reserved = await this.repo.reserveAttempt(
      target.id,
      purpose,
      new Date(),
      OTP_MAX_ATTEMPTS,
    );
    if (!reserved) {
      this.fail(target, purpose, await this.whyUnusable(target.id, purpose));
    }

    const codeHash = hashCode(code);
    const same =
      reserved.codeHash !== null &&
      crypto.timingSafeEqual(
        Buffer.from(reserved.codeHash),
        Buffer.from(codeHash),
      );
    if (!same) {
      this.fail(
        target,
        purpose,
        `틀림 (${reserved.attempts}/${OTP_MAX_ATTEMPTS})`,
      );
    }
    return codeHash;
  }

  private fail(target: User, purpose: OtpPurpose, reason: string): never {
    this.logger.log(
      `인증 코드 확인 실패: ${reason} user=${target.id} purpose=${purpose}`,
    );
    throw new ValidationError(OTP_INVALID_MESSAGE);
  }

  private async whyUnusable(userId: string, purpose: OtpPurpose) {
    const row = await this.repo.findByUserId(userId);
    if (!row) return '발송 기록 없음';
    if (row.purpose !== purpose) return `다른 용도 코드(${row.purpose})`;
    if (row.codeHash === null) return '이미 사용됨';
    if (row.attempts >= OTP_MAX_ATTEMPTS) return '5회 초과';
    return '만료';
  }

  private async isDailyLimited(userId: string, now: Date) {
    const row = await this.repo.findByUserId(userId);
    if (!row) return false;
    const windowOpen =
      row.sendWindowStartedAt.getTime() > now.getTime() - OTP_DAILY_WINDOW_MS;
    return windowOpen && row.sendCount >= OTP_DAILY_SEND_LIMIT;
  }
}
