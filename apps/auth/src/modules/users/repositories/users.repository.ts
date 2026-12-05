import { DATABASE, type Database, type Tx } from '@/database/database.types';
import { User, user } from '@/database/schema';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';

export type InsertUserInput = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
};

@Injectable()
export class UsersRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findUserById(userId: string): Promise<User | null> {
    const [row] = await this.db
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);

    return row ?? null;
  }

  // 대소문자 무시 비교. 양쪽 다 Postgres lower() 로 — JS toLowerCase 와 규칙이 다른 문자(그리스어 σ/ς 등)가 있어서.
  // 예전(better-auth) 행은 대소문자가 섞였을 수 있다
  async findUserByEmail(email: string): Promise<User | null> {
    const [row] = await this.db
      .select()
      .from(user)
      .where(eq(sql`lower(${user.email})`, sql`lower(${email})`))
      .limit(1);

    return row ?? null;
  }

  // email UNIQUE 에 걸리면(동시 가입) null
  async insertUser(input: InsertUserInput): Promise<User | null> {
    const [row] = await this.db
      .insert(user)
      .values(input)
      .onConflictDoNothing({ target: user.email })
      .returning();

    return row ?? null;
  }

  // 트랜잭션 안에서 user 행을 잠그고(FOR SHARE) 비밀번호 해시를 읽는다.
  // 같은 행을 UPDATE 하는 쪽(되찾기)과 순서가 정해진다
  async findPasswordHashForShare(
    userId: string,
    tx: Tx,
  ): Promise<string | null> {
    const [row] = await tx
      .select({ passwordHash: user.passwordHash })
      .from(user)
      .where(eq(user.id, userId))
      .for('share');
    return row?.passwordHash ?? null;
  }

  async markEmailVerified(userId: string, tx: Tx) {
    await tx
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.id, userId));
  }

  // 되찾기: 비밀번호·이름 교체 + 인증 (같은 id = 같은 sub)
  async replaceCredentials(
    userId: string,
    input: { passwordHash: string; name: string },
    tx: Tx,
  ) {
    await tx
      .update(user)
      .set({ ...input, emailVerified: true })
      .where(eq(user.id, userId));
  }
}
