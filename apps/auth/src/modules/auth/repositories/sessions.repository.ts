import { DATABASE, type Database } from '@/database/database.types';
import { Session, session } from '@/database/schema';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, lt } from 'drizzle-orm';

export type InsertSessionInput = typeof session.$inferInsert;

@Injectable()
export class SessionsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertSession(input: InsertSessionInput) {
    await this.db.insert(session).values(input);
  }

  async findSessionByTokenHash(tokenHash: string): Promise<Session | null> {
    const [row] = await this.db
      .select()
      .from(session)
      .where(eq(session.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  }

  // 더 늦은 만료로만 바꾼다. 동시 요청 중 늦게 도착한 옛 값이 새 값을 덮어쓰지 않게
  async extendExpiresAt(id: string, expiresAt: Date) {
    await this.db
      .update(session)
      .set({ expiresAt })
      .where(and(eq(session.id, id), lt(session.expiresAt, expiresAt)));
  }
}
