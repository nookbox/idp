import {
  ForbiddenError,
  UnauthorizedError,
} from '@/common/errors/domain.error';
import { DATABASE, type Database } from '@/database/database.types';
import { User } from '@/database/schema';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import argon2 from 'argon2';
import * as crypto from 'crypto';
import { UsersReader } from '../../users/readers/users.reader';
import {
  LOGIN_FAILED_MESSAGE,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
} from '../constants/auth.constants';
import { SessionsRepository } from '../repositories/sessions.repository';
import { IssuedSession } from '../types/auth.types';

@Injectable()
export class AuthManager implements OnModuleInit {
  // 없는 이메일일 때도 argon2.verify 를 한 번 돌리려고 쓰는 가짜 해시 (응답 시간으로 가입 여부가 새지 않게)
  private dummyHash?: Promise<string>;

  constructor(
    @Inject(DATABASE) private readonly db: Database, // 트랜잭션 시작용
    private readonly usersReader: UsersReader,
    private readonly sessionsRepository: SessionsRepository,
  ) {}

  // 서버가 뜰 때 미리 만들어 둔다 (첫 요청만 느려서 가입 여부가 새는 것 방지)
  async onModuleInit() {
    await this.getDummyHash();
  }

  // argon2id, 라이브러리 기본값(64MiB·t=3·p=4). 파라미터는 해시 문자열 안에 같이 저장된다
  hashPassword(password: string) {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  // 이메일·비밀번호 확인. 실패 이유(없음·틀림·소셜 전용)는 밖에서 구분할 수 없게 같은 에러
  // 밴은 비밀번호가 맞은 뒤에만 알려준다 (비밀번호 모르는 사람에겐 밴 여부도 안 보임)
  async verifyCredentials(email: string, password: string): Promise<User> {
    const found = await this.usersReader.getUserByEmail(email);

    const hash = found?.passwordHash ?? (await this.getDummyHash());
    const ok = await argon2.verify(hash, password);

    if (!found?.passwordHash || !ok) {
      throw new UnauthorizedError(LOGIN_FAILED_MESSAGE);
    }
    if (found.bannedAt) {
      throw new ForbiddenError('이용이 정지된 계정입니다');
    }
    return found;
  }

  // 로그인 성공마다 새 행·새 토큰 (세션 고정 방지). 쿠키엔 원문, DB 엔 sha256 해시만
  async createSession(userId: string): Promise<IssuedSession> {
    const { row, issued } = this.newSession(userId);
    await this.sessionsRepository.insertSession(row);
    return issued;
  }

  // 로그인용: 확인한 비밀번호가 세션 INSERT 순간까지 그대로여야 한다 (동시 되찾기로 바뀌었으면 로그인 실패)
  async createLoginSession(verified: User): Promise<IssuedSession> {
    const { row, issued } = this.newSession(verified.id);

    // user 행 FOR SHARE: 동시에 진행 중인 되찾기(비밀번호 교체 + 세션 전부 폐기)와 순서를 정한다 —
    // 되찾기가 먼저면 새 해시를 보고 거절, 로그인이 먼저면 되찾기가 이 세션까지 폐기
    const inserted = await this.db.transaction(async (tx) => {
      const current = await this.usersReader.lockPasswordHash(verified.id, tx);
      if (current !== verified.passwordHash) return false;
      await this.sessionsRepository.insertSession(row, tx);
      return true;
    });
    if (!inserted) throw new UnauthorizedError(LOGIN_FAILED_MESSAGE);
    return issued;
  }

  private newSession(userId: string) {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('base64url');

    const now = new Date();
    const row = {
      id: crypto.randomUUID(),
      tokenHash,
      userId,
      authTime: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    };
    const issued: IssuedSession = {
      token,
      cookieExpiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS),
    };
    return { row, issued };
  }

  private getDummyHash() {
    this.dummyHash ??= this.hashPassword(
      crypto.randomBytes(16).toString('hex'),
    );
    return this.dummyHash;
  }
}
