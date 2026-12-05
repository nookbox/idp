import { RequestContext } from '@/common/logger';
import { OidcAuthorizationCodesRow } from '@/database/schema';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Request } from 'express';
import { AuthorizeQueryDto } from '../dto/authorize-query.dto';
import { ConsentBodyDto } from '../dto/consent.dto';
import { EndSessionDto } from '../dto/end-session.dto';
import { OidcManager } from '../managers/oidc.manager';
import { SessionManager } from '../../auth/managers/session.manager';
import { CurrentSession } from '../../auth/types/auth.types';
import { readSessionToken } from '../../auth/utils/session-cookie';
import { OidcReader } from '../readers/oidc.reader';
import type {
  AccessTokenSubject,
  IssueRefreshTokenInput,
} from '../types/oidc.types';
import { IssueCodeInput } from '../types/oidc.types';
@Injectable()
export class OidcService implements OnModuleInit {
  private readonly logger = new Logger(OidcService.name);

  constructor(
    private readonly manager: OidcManager,
    private readonly reader: OidcReader,
    private readonly sessionManager: SessionManager,
  ) {}

  // 서버가 뜨기 전 데이터베이스 연결 확인, 초기 데이터 적재 등 수행
  async onModuleInit() {
    this.logger.log('모듈 초기화 완료: onModuleInit 실행됨');
    await this.manager.ensureSigningKey();
  }

  getPublicKeys() {
    return this.reader.getPublicKeys();
  }

  authorize(ctx: RequestContext, query: AuthorizeQueryDto) {
    return this.manager.validateAuthorizeRequest(ctx, query);
  }

  // IdP 세션 쿠키 → 로그인한 사용자 + 세션 (미로그인이면 null)
  getCurrentSession(req: Request): Promise<CurrentSession | null> {
    return this.sessionManager.authenticate(readSessionToken(req));
  }

  needsConsent(clientId: string, userId: string, scope: string) {
    return this.manager.needsConsent(clientId, userId, scope);
  }

  makeConsentUrl(query: AuthorizeQueryDto, userId: string) {
    return this.manager.makeConsentUrl(query, userId);
  }

  decideConsent(
    ctx: RequestContext,
    body: ConsentBodyDto,
    userId: string,
    authTime: Date,
  ) {
    return this.manager.decideConsent(ctx, body, userId, authTime);
  }

  issueAuthorizationCode(input: IssueCodeInput) {
    return this.manager.issueAuthorizationCode(input);
  }

  authenticateClient(clientId: string, clientSecret: string) {
    return this.manager.authenticateClient(clientId, clientSecret);
  }

  validateCode(
    code: string,
    clientId: string,
    redirectUri: string,
    codeVerifier: string,
  ) {
    return this.manager.validateCode(code, clientId, redirectUri, codeVerifier);
  }

  async issueIdToken(authCode: OidcAuthorizationCodesRow): Promise<string> {
    return await this.manager.issueIdToken(authCode);
  }

  async issueAccessToken(subject: AccessTokenSubject): Promise<string> {
    return await this.manager.issueAccessToken(subject);
  }

  async issueRefreshToken(input: IssueRefreshTokenInput) {
    return await this.manager.issueRefreshToken(input);
  }

  rotateRefreshToken(
    ctx: RequestContext,
    refreshToken: string,
    clientId: string,
  ) {
    return this.manager.rotateRefreshToken(ctx, refreshToken, clientId);
  }

  userInfo(accessToken: string) {
    return this.manager.getUserInfo(accessToken);
  }

  // RP-Initiated Logout. 판단은 manager, 세션 폐기는 sessionManager.
  // 실패면 이유 문자열, logout 이면 세션을 폐기했는지(revoked → 컨트롤러가 쿠키 삭제)도 같이
  async endSession(ctx: RequestContext, params: EndSessionDto, req: Request) {
    const decision = await this.manager.decideEndSession(ctx, params);
    if (typeof decision === 'string' || decision.kind === 'confirm') {
      return decision;
    }

    // refresh token 은 건드리지 않는다 (9-8)
    const revoked = await this.sessionManager.revokeIfOwnedBy(
      readSessionToken(req),
      decision.userId,
    );
    return { ...decision, revoked };
  }

  revokeConsent(userId: string, clientId: string) {
    return this.manager.revokeConsent(userId, clientId);
  }
}
