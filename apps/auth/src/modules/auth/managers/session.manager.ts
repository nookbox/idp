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

// 쿠키엔 원문, DB 엔 sha256 해시만
function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('base64url');
}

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

    const found = await this.sessionsRepository.findSessionByTokenHash(
      hashToken(token),
    );
    if (!found || found.revokedAt) return null;

    const now = Date.now();
    const absoluteEnd = found.authTime.getTime() + SESSION_ABSOLUTE_TTL_MS;
    if (found.expiresAt.getTime() <= now || absoluteEnd <= now) return null;

    const user = await this.usersReader.getUser(found.userId);
    if (!user || user.bannedAt) return null;

    const session = await this.extendIfDue(found, now, absoluteEnd);
    return { user, session };
  }

  // POST /api/auth/logout: 쿠키의 세션 폐기. 만료됐어도 행이 있으면 폐기, 없으면 아무것도 안 함 (멱등)
  async revoke(token: string | undefined) {
    if (!token) return;
    const found = await this.sessionsRepository.findSessionByTokenHash(
      hashToken(token),
    );
    if (found)
      await this.sessionsRepository.revokeSession(found.id, new Date());
  }

  // end_session: 쿠키의 세션이 그 사용자(id_token_hint 의 sub)의 것일 때만 폐기. 폐기했으면 true
  // 다른 사람의 hint 로 지금 사용자를 로그아웃시키지 않는다.
  // authenticate 를 안 쓴다: 밴·만료 세션도 행은 폐기해야 해서 (밴이 풀리면 다시 살아나지 않게). 연장도 안 함
  async revokeIfOwnedBy(
    token: string | undefined,
    userId: string,
  ): Promise<boolean> {
    if (!token) return false;
    const found = await this.sessionsRepository.findSessionByTokenHash(
      hashToken(token),
    );
    if (!found || found.userId !== userId) return false;
    await this.sessionsRepository.revokeSession(found.id, new Date());
    return true;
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
