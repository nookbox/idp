import { DATABASE, type Database, type Tx } from '@/database/database.types';
import { Session, session } from '@/database/schema';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lt } from 'drizzle-orm';

export type InsertSessionInput = typeof session.$inferInsert;

@Injectable()
export class SessionsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertSession(input: InsertSessionInput, tx: Tx | Database = this.db) {
    await tx.insert(session).values(input);
  }

  // 그 사용자의 살아 있는 세션 전부 폐기. 폐기한 개수
  async revokeAllForUser(userId: string, now: Date, tx: Tx): Promise<number> {
    const rows = await tx
      .update(session)
      .set({ revokedAt: now })
      .where(and(eq(session.userId, userId), isNull(session.revokedAt)))
      .returning({ id: session.id });
    return rows.length;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<Session | null> {
    const [row] = await this.db
      .select()
      .from(session)
      .where(eq(session.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  }

  // 세션 하나 폐기 (로그아웃). 이미 폐기된 행은 그대로 (처음 폐기한 시각 유지)
  async revokeSession(id: string, now: Date) {
    await this.db
      .update(session)
      .set({ revokedAt: now })
      .where(and(eq(session.id, id), isNull(session.revokedAt)));
  }

  // 더 늦은 만료로만 바꾼다. 동시 요청 중 늦게 도착한 옛 값이 새 값을 덮어쓰지 않게
  async extendExpiresAt(id: string, expiresAt: Date) {
    await this.db
      .update(session)
      .set({ expiresAt })
      .where(and(eq(session.id, id), lt(session.expiresAt, expiresAt)));
  }
}
