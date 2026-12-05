import { ConflictError } from '@/common/errors/domain.error';
import type { Tx } from '@/database/database.types';
import { User } from '@/database/schema';
import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { UsersRepository } from '../repositories/users.repository';
import { CreateUserInput } from '../types/users.types';

// 이메일 비교·저장은 항상 이 모양으로 (앞뒤 공백 제거 + 소문자)
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

@Injectable()
export class UsersManager {
  constructor(private readonly repo: UsersRepository) {}

  // 이미 있는 이메일이면 409. 예전 행(비밀번호 없음)도 409 —
  // 이메일 인증 없이 덮어쓰면 남의 계정을 가져갈 수 있어서. 되찾기는 비밀번호 재설정(이메일 인증)으로
  async createUser(input: CreateUserInput): Promise<User> {
    if (await this.repo.findUserByEmail(input.email)) {
      throw new ConflictError('이미 가입된 이메일입니다');
    }

    const created = await this.repo.insertUser({
      id: crypto.randomUUID(),
      ...input,
    });
    // 위 확인과 INSERT 사이에 같은 이메일이 먼저 들어온 경우
    if (!created) {
      throw new ConflictError('이미 가입된 이메일입니다');
    }

    return created;
  }

  // 아래 둘은 부르는 쪽(auth)의 트랜잭션 안에서 돈다
  markEmailVerified(userId: string, tx: Tx) {
    return this.repo.markEmailVerified(userId, tx);
  }

  replaceCredentials(
    userId: string,
    input: { passwordHash: string; name: string },
    tx: Tx,
  ) {
    return this.repo.replaceCredentials(userId, input, tx);
  }
}
