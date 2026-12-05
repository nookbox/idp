import { Session } from '@/database/schema';
import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { UsersReader } from '../../users/readers/users.reader';
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_EXTEND_AFTER_MS,
  SESSION_IDLE_TTL_MS,
} from '../constants/auth.constants';
import { SessionsRepository } from '../repositories/sessions.repository';
import { CurrentSession } from '../types/auth.types';

// 세션 쿠키 → "지금 로그인한 사람". /authorize·동의 API 가 쓴다
@Injectable()
export class SessionManager {
  constructor(
    private readonly sessionsRepository: SessionsRepository,
    private readonly usersReader: UsersReader,
  ) {}

  // 하나라도 걸리면 미로그인(null): 행 없음 / 폐기됨 / 7일 미사용 / 로그인 후 30일 / 사용자 없음 / 밴
  async authenticate(
    token: string | undefined,
  ): Promise<CurrentSession | null> {
    if (!token) return null;

    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('base64url');
    const found =
      await this.sessionsRepository.findSessionByTokenHash(tokenHash);
    if (!found || found.revokedAt) return null;

    const now = Date.now();
    const absoluteEnd = found.authTime.getTime() + SESSION_ABSOLUTE_TTL_MS;
    if (found.expiresAt.getTime() <= now || absoluteEnd <= now) return null;

    const user = await this.usersReader.getUser(found.userId);
    if (!user || user.bannedAt) return null;

    const session = await this.extendIfDue(found, now, absoluteEnd);
    return { user, session };
  }

  // sliding: 마지막 연장(= expires_at - 7일) 후 하루 넘었을 때만 UPDATE. 30일 상한은 못 넘음
  private async extendIfDue(found: Session, now: number, absoluteEnd: number) {
    const lastExtended = found.expiresAt.getTime() - SESSION_IDLE_TTL_MS;
    if (now - lastExtended < SESSION_EXTEND_AFTER_MS) return found;

    const expiresAt = new Date(
      Math.min(now + SESSION_IDLE_TTL_MS, absoluteEnd),
    );
    // 30일 상한에 닿아 더 못 늘리면 UPDATE 안 함 (상한 근처에서 매 요청 쓰기 방지)
    if (expiresAt.getTime() <= found.expiresAt.getTime()) return found;

    await this.sessionsRepository.extendExpiresAt(found.id, expiresAt);
    return { ...found, expiresAt };
  }
}
