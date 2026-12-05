import { DATABASE, type Database } from '@/database/database.types';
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
}
