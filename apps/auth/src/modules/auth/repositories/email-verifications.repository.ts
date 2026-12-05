import { DATABASE, type Database, type Tx } from '@/database/database.types';
import {
  EmailVerification,
  emailVerification,
  oidcAuthorizationCodes,
  oidcRefreshTokens,
} from '@/database/schema';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';

export type OtpPurpose = 'verify' | 'recover';

export type ClaimSendInput = {
  userId: string;
  purpose: OtpPurpose;
  codeHash: string;
  expiresAt: Date;
  now: Date;
  cooldownEdge: Date; // 이 시각 이전에 마지막으로 보냈어야 다시 보낼 수 있음
  windowEdge: Date; // 하루 창이 이 시각 이전에 시작했으면 창을 새로 시작
  dailyLimit: number;
};

// postgres-js 는 raw sql 안의 Date 를 못 받아서 문자열 + 캐스트로
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

// 이메일 인증 코드 (+ 되찾기 때 oidc 테이블 쓰기 두 개)
@Injectable()
export class EmailVerificationsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findByUserId(userId: string): Promise<EmailVerification | null> {
    const [row] = await this.db
      .select()
      .from(emailVerification)
      .where(eq(emailVerification.userId, userId))
      .limit(1);
    return row ?? null;
  }

  // 발송 자리 잡기 (원자적): 쿨다운·하루 상한을 통과할 때만 새 코드로 덮어쓰고 횟수 +1.
  // 막히면 null. 동시 재전송이 둘 다 통과하지 못하게 조건을 UPDATE 안에 둔다
  async claimSend(input: ClaimSendInput): Promise<EmailVerification | null> {
    const t = emailVerification;
    const windowExpired = sql`${t.sendWindowStartedAt} <= ${ts(input.windowEdge)}`;

    const [row] = await this.db
      .insert(t)
      .values({
        userId: input.userId,
        purpose: input.purpose,
        codeHash: input.codeHash,
        expiresAt: input.expiresAt,
        attempts: 0,
        lastSentAt: input.now,
        sendCount: 1,
        sendWindowStartedAt: input.now,
      })
      .onConflictDoUpdate({
        target: t.userId,
        set: {
          purpose: input.purpose,
          codeHash: input.codeHash,
          expiresAt: input.expiresAt,
          attempts: 0,
          lastSentAt: input.now,
          sendCount: sql`CASE WHEN ${windowExpired} THEN 1 ELSE ${t.sendCount} + 1 END`,
          sendWindowStartedAt: sql`CASE WHEN ${windowExpired} THEN ${ts(input.now)} ELSE ${t.sendWindowStartedAt} END`,
        },
        setWhere: and(
          or(isNull(t.lastSentAt), lte(t.lastSentAt, input.cooldownEdge)),
          or(windowExpired, lt(t.sendCount, input.dailyLimit)),
        ),
      })
      .returning();

    return row ?? null;
  }

  // 메일 발송 실패: 이번 발송을 하루 횟수·쿨다운에서 뺀다 ("실패는 안 셈").
  // - 횟수: 이 발송이 지금 하루 창에 들어 있을 때만 -1 (그 사이 창이 새로 시작됐으면 이미 안 세짐)
  // - 쿨다운: 이 claim 의 코드가 아직 그대로일 때만 풀기 — 그 사이 성공한 다른 발송의 쿨다운은 유지
  async releaseSend(userId: string, codeHash: string, claimedAt: Date) {
    const t = emailVerification;
    const inWindow = sql`${t.sendWindowStartedAt} <= ${ts(claimedAt)}`;
    await this.db
      .update(t)
      .set({
        sendCount: sql`CASE WHEN ${inWindow} THEN greatest(${t.sendCount} - 1, 0) ELSE ${t.sendCount} END`,
        lastSentAt: sql`CASE WHEN ${t.codeHash} = ${codeHash} THEN NULL ELSE ${t.lastSentAt} END`,
      })
      .where(eq(t.userId, userId));
  }

  // 확인 시도 한 번 쓰기 (원자적): 쓸 수 있는 코드(용도 같음·안 씀·안 만료·5회 미만)면 attempts+1 후 행, 아니면 null.
  // 비교 전에 먼저 세서, 동시에 여러 번 보내도 5번을 못 넘는다
  async reserveAttempt(
    userId: string,
    purpose: OtpPurpose,
    now: Date,
    maxAttempts: number,
  ): Promise<EmailVerification | null> {
    const t = emailVerification;
    const [row] = await this.db
      .update(t)
      .set({ attempts: sql`${t.attempts} + 1` })
      .where(
        and(
          eq(t.userId, userId),
          eq(t.purpose, purpose),
          isNotNull(t.codeHash),
          gt(t.expiresAt, now),
          lt(t.attempts, maxAttempts),
        ),
      )
      .returning();
    return row ?? null;
  }

  // ── 아래는 부르는 쪽(manager)의 트랜잭션 안에서 돈다 ──

  // 코드 소비 (code_hash → null). 이미 누가 썼으면 false — 동시에 두 번 맞혀도 한 번만 성공
  async consumeCode(userId: string, codeHash: string, tx: Tx) {
    const rows = await tx
      .update(emailVerification)
      .set({ codeHash: null })
      .where(
        and(
          eq(emailVerification.userId, userId),
          eq(emailVerification.codeHash, codeHash),
        ),
      )
      .returning({ userId: emailVerification.userId });
    return rows.length > 0;
  }

  // 되찾기: 그 사용자의 refresh token 전부 폐기. 폐기한 개수.
  // oidc 테이블이지만 여기 둔다 — oidc 모듈이 auth 를 import 해서 반대로 부르면 순환
  async revokeRefreshTokensForUser(userId: string, tx: Tx) {
    const rows = await tx
      .update(oidcRefreshTokens)
      .set({ revoked: true })
      .where(
        and(
          eq(oidcRefreshTokens.userId, userId),
          eq(oidcRefreshTokens.revoked, false),
        ),
      )
      .returning({ tokenHash: oidcRefreshTokens.tokenHash });
    return rows.length;
  }

  // 되찾기: 아직 교환 안 된 authorization code 삭제 (선점자가 쥔 콜백 URL 로 토큰을 못 받게). 같은 이유로 여기
  async deleteUnusedAuthorizationCodes(userId: string, tx: Tx) {
    const rows = await tx
      .delete(oidcAuthorizationCodes)
      .where(
        and(
          eq(oidcAuthorizationCodes.userId, userId),
          isNull(oidcAuthorizationCodes.usedAt),
        ),
      )
      .returning({ codeHash: oidcAuthorizationCodes.codeHash });
    return rows.length;
  }
}
