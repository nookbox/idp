import type { Tx } from '@/database/database.types';
import { User } from '@/database/schema';
import { Injectable } from '@nestjs/common';
import { UsersRepository } from '../repositories/users.repository';

// 사용자 조회 전용. 다른 모듈(oidc 등)은 이 Reader 로만 사용자를 읽는다.
@Injectable()
export class UsersReader {
  constructor(private readonly repo: UsersRepository) {}

  getUser(userId: string): Promise<User | null> {
    return this.repo.findUserById(userId);
  }

  // email 은 normalizeEmail 을 거친 값
  getUserByEmail(email: string): Promise<User | null> {
    return this.repo.findUserByEmail(email);
  }

  // 트랜잭션 안에서 잠그고 읽기 (로그인이 동시 되찾기와 순서를 정할 때)
  lockPasswordHash(userId: string, tx: Tx): Promise<string | null> {
    return this.repo.findPasswordHashForShare(userId, tx);
  }
}
