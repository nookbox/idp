import { DATABASE, type Database } from '@/database/database.types';
import {
  AuthorizationCodeInsert,
  jwks,
  oidcAuthorizationCodes,
  OidcAuthorizationCodesRow,
  OidcClientRow,
  oidcClients,
  OidcConsentRow,
  oidcConsents,
  oidcRefreshTokens,
  OidcRefreshTokenRow,
  RefreshTokenInsert,
} from '@/database/schema';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';

type JwksInsert = typeof jwks.$inferInsert;

// OIDC 도메인의 DB 접근을 한 곳에 모은다 (테이블별이 아니라 도메인별 1개).
// 판단은 하지 않는다. 찾아서 돌려주거나, 받은 값을 그대로 쓴다.
@Injectable()
export class OidcRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // ─────────────────────────────────────────
  // 서명 키 (jwks)
  // ─────────────────────────────────────────
  async findActiveSigningKey() {
    const [row] = await this.db
      .select()
      .from(jwks)
      .where(eq(jwks.active, true))
      .limit(1);

    return row ?? null;
  }

  async findAllPublicKeys() {
    return await this.db
      .select({ kid: jwks.kid, publicJwk: jwks.publicJwk })
      .from(jwks);
  }

  async insertSigningKey(values: JwksInsert) {
    await this.db.insert(jwks).values(values);
  }

  // ─────────────────────────────────────────
  // 등록된 RP (oidc_clients)
  // ─────────────────────────────────────────
  async findClientById(clientId: string): Promise<OidcClientRow | null> {
    const [row] = await this.db
      .select()
      .from(oidcClients)
      .where(eq(oidcClients.clientId, clientId))
      .limit(1);

    return row ?? null;
  }

  // ─────────────────────────────────────────
  // authorization code
  // ─────────────────────────────────────────
  async insertAuthorizationCode(values: AuthorizationCodeInsert) {
    await this.db.insert(oidcAuthorizationCodes).values(values);
  }

  // ─────────────────────────────────────────
  // refresh token
  // ─────────────────────────────────────────
  async insertRefreshToken(values: RefreshTokenInsert) {
    await this.db.insert(oidcRefreshTokens).values(values);
  }

  async findRefreshTokenByHash(
    tokenHash: string,
  ): Promise<OidcRefreshTokenRow | null> {
    const [row] = await this.db
      .select()
      .from(oidcRefreshTokens)
      .where(eq(oidcRefreshTokens.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  }

  // 살아있는(안 썼고 폐기 안 된) 토큰일 때만 사용 처리. 바뀐 행이 있으면 true.
  // markCodeUsed 와 같은 원리: 동시에 두 요청이 와도 하나만 성공한다
  async markRefreshTokenUsed(tokenHash: string): Promise<boolean> {
    const [row] = await this.db
      .update(oidcRefreshTokens)
      .set({ usedAt: new Date(), revoked: true })
      .where(
        and(
          eq(oidcRefreshTokens.tokenHash, tokenHash),
          eq(oidcRefreshTokens.revoked, false),
          isNull(oidcRefreshTokens.usedAt),
        ),
      )
      .returning({ tokenHash: oidcRefreshTokens.tokenHash });

    return !!row;
  }

  // 같은 로그인에서 나온 토큰 전부 폐기 (재사용 감지 시)
  async revokeRefreshTokenFamily(familyId: string) {
    await this.db
      .update(oidcRefreshTokens)
      .set({ revoked: true })
      .where(eq(oidcRefreshTokens.familyId, familyId));
  }

  async findCodeByHash(
    codeHash: string,
  ): Promise<OidcAuthorizationCodesRow | null> {
    const [row] = await this.db
      .select()
      .from(oidcAuthorizationCodes)
      .where(eq(oidcAuthorizationCodes.codeHash, codeHash))
      .limit(1);

    return row ?? null;
  }

  // 아직 안 쓴 code 일 때만 used_at 을 채운다. 바뀐 행이 있으면 true.
  // WHERE used_at IS NULL 이라 같은 code 로 동시에 두 요청이 와도 하나만 성공한다
  async markCodeUsed(codeHash: string): Promise<boolean> {
    const [row] = await this.db
      .update(oidcAuthorizationCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(oidcAuthorizationCodes.codeHash, codeHash),
          isNull(oidcAuthorizationCodes.usedAt),
        ),
      )
      .returning({ codeHash: oidcAuthorizationCodes.codeHash });

    return !!row;
  }

  // ─────────────────────────────────────────
  // 동의 (oidc_consents) — user + client 당 1행
  // ─────────────────────────────────────────
  async findConsent(
    userId: string,
    clientId: string,
  ): Promise<OidcConsentRow | null> {
    const [row] = await this.db
      .select()
      .from(oidcConsents)
      .where(
        and(
          eq(oidcConsents.userId, userId),
          eq(oidcConsents.clientId, clientId),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  // 있으면 scope 만 바꾸고, 없으면 새로 넣는다
  async upsertConsent(userId: string, clientId: string, scope: string) {
    await this.db
      .insert(oidcConsents)
      .values({ userId, clientId, scope })
      .onConflictDoUpdate({
        target: [oidcConsents.userId, oidcConsents.clientId],
        set: { scope },
      });
  }

  async deleteConsentAndRevokeTokens(userId: string, clientId: string) {
    await this.db.transaction(async (tx) => {
      await tx
        .update(oidcRefreshTokens)
        .set({ revoked: true })
        .where(
          and(
            eq(oidcRefreshTokens.userId, userId),
            eq(oidcRefreshTokens.clientId, clientId),
          ),
        );

      await tx
        .delete(oidcConsents)
        .where(
          and(
            eq(oidcConsents.userId, userId),
            eq(oidcConsents.clientId, clientId),
          ),
        );
    });
  }
}
