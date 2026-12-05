import { AppLogger, RequestContext } from '@/common/logger';
import { env } from '@/config/oidc-config';
import { OidcAuthorizationCodesRow, User } from '@/database/schema';
import { Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as jose from 'jose';
import { UsersReader } from '../../users/readers/users.reader';
import {
  CODE_TTL_SECONDS,
  CONSENT_URL_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from '../constants/oidc.constants';
import { encryptPrivateJwk } from '../crypto/signing-key-cipher';
import { AuthorizeQueryDto } from '../dto/authorize-query.dto';
import { ConsentBodyDto } from '../dto/consent.dto';
import { EndSessionDto } from '../dto/end-session.dto';
import { OidcReader } from '../readers/oidc.reader';
import { OidcRepository } from '../repositories/oidc.repository';
import {
  AccessTokenPayload,
  AccessTokenSubject,
  EndSessionDecision,
  IssueCodeInput,
  IssueRefreshTokenInput,
} from '../types/oidc.types';

// base64url(sha256(code_verifier)) 는 패딩 없이 항상 43자
const S256_CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

function splitScope(scope?: string | null): string[] {
  return scope ? scope.split(/\s+/).filter(Boolean) : [];
}

function hasScope(
  scope: string | null | undefined,
  name: string,
): scope is string {
  return splitScope(scope).includes(name);
}

// 동의 화면 URL 에 싣는 /authorize 파라미터 (이것만 서명·복원한다)
const CONSENT_QUERY_KEYS = [
  'client_id',
  'redirect_uri',
  'response_type',
  'scope',
  'state',
  'code_challenge',
  'code_challenge_method',
  'nonce',
] as const;

// 서명 = HMAC(정렬한 파라미터 + exp + 사용자 id).
// 사용자 id 는 URL 에 안 싣고 서명에만 섞는다 → 다른 사람이 로그인한 상태로 보내면 서명이 안 맞음
// 정렬하는 이유: 같은 내용이면 순서가 달라도 같은 서명이 나와야 해서
function signConsentParams(params: Record<string, string>, userId: string) {
  const canonical = new URLSearchParams(
    Object.entries({ ...params, sub: userId }).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ),
  ).toString();

  return crypto
    .createHmac('sha256', Buffer.from(env.OIDC_CONSENT_SECRET, 'base64'))
    .update(canonical)
    .digest('base64url');
}

function scopeToClaims(scope: string, user: User) {
  const scopes = scope.split(/\s+/);

  const claims = {
    ...(scopes.includes('email') && {
      email: user.email,
      email_verified: user.emailVerified,
    }),
    ...(scopes.includes('profile') && {
      name: user.name,
      picture: user.image ?? undefined,
    }),
  };

  return claims;
}

// 검증 + 비즈니스 로직 + DB 쓰기.
// OIDC 엔드포인트는 에러 응답 모양이 스펙으로 정해져 있어서(302 error / { error }),
// 실패는 throw 하지 않고 이유 문자열로 돌려준다. 컨트롤러가 그걸 보고 응답 모양을 정한다.
@Injectable()
export class OidcManager {
  // onModuleInit 처럼 요청이 없는 곳에서 쓰는 로거
  private readonly logger = new Logger(OidcManager.name);

  constructor(
    private readonly oidcRepository: OidcRepository,
    private readonly oidcReader: OidcReader,
    private readonly usersReader: UsersReader,
    private readonly appLogger: AppLogger,
  ) {
    this.appLogger.setContext(OidcManager.name);
  }

  // ─────────────────────────────────────────
  // 서명 키: 활성 키가 없으면 새로 만든다 (단계 3)
  // ─────────────────────────────────────────
  async ensureSigningKey() {
    const activeKey = await this.oidcRepository.findActiveSigningKey();
    if (activeKey) return;

    this.logger.warn('활성화된 JWKS 키를 찾을 수 없습니다.');

    const { publicKey, privateKey } = await jose.generateKeyPair('RS256', {
      extractable: true,
    });

    const publicJwk = await jose.exportJWK(publicKey);
    const privateJwk = await jose.exportJWK(privateKey);

    const encryptedPrivateJwk = await encryptPrivateJwk(privateJwk);

    await this.oidcRepository.insertSigningKey({
      kid: crypto.randomUUID(),
      publicJwk,
      privateJwk: encryptedPrivateJwk,
      active: true,
    });

    this.logger.log(`새로운 JWKS 키 생성되었습니다.`);
  }

  // ─────────────────────────────────────────
  // /authorize 파라미터 검증 (단계 4 ②)
  // ─────────────────────────────────────────
  async validateAuthorizeRequest(
    ctx: RequestContext,
    query: AuthorizeQueryDto,
  ) {
    const {
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: responseType,
      scope,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
    } = query;

    const RPClient = await this.oidcReader.getClient(clientId);

    if (!RPClient) {
      this.appLogger.warn(ctx, '등록되지 않은 client_id', { clientId });
      return 'client_Unregistered';
    }

    if (!RPClient.redirectUris.includes(redirectUri)) {
      this.appLogger.warn(ctx, '등록되지 않은 redirect_uri', {
        clientId,
        redirectUri,
      });
      return 'redirect_uri_mismatch';
    }

    if (responseType !== 'code') {
      this.appLogger.warn(ctx, '지원되지 않는 response_type', {
        clientId,
        responseType,
      });

      return 'unsupported_response_type';
    }

    // 공백 구분 목록이라 단어 단위로 비교 ("openidx" 같은 부분 일치 방지)
    if (!hasScope(scope, 'openid')) {
      this.appLogger.warn(ctx, 'scope 에 openid 없음', { clientId, scope });

      return 'invalid_scope';
    }

    if (
      !codeChallenge ||
      !S256_CODE_CHALLENGE.test(codeChallenge) ||
      codeChallengeMethod !== 'S256'
    ) {
      this.appLogger.warn(ctx, 'PKCE 파라미터 누락, 형식 오류 또는 S256 아님', {
        clientId,
        codeChallengeMethod,
      });

      return 'invalid_request';
    }

    return { scope, codeChallenge };
  }

  // ─────────────────────────────────────────
  // authorization code 발급 (단계 4 ④)
  // ─────────────────────────────────────────
  async issueAuthorizationCode(input: IssueCodeInput) {
    const code = crypto.randomBytes(48).toString('base64url');
    const codeHash = crypto
      .createHash('sha256')
      .update(code)
      .digest('base64url');

    // 5분
    const expiresAt = new Date(Date.now() + CODE_TTL_SECONDS * 1000);

    await this.oidcRepository.insertAuthorizationCode({
      codeHash,
      clientId: input.clientId,
      userId: input.userId,
      redirectUri: input.redirectUri,
      scope: input.scope,
      nonce: input.nonce,
      codeChallenge: input.codeChallenge,
      authTime: input.authTime,
      expiresAt,
    });

    return code;
  }

  async issueRefreshToken(input: IssueRefreshTokenInput) {
    const { clientId, userId, scope, familyId } = input;

    // 공백 구분 목록이라 단어 단위로 비교 ("openidx" 같은 부분 일치 방지)
    if (!hasScope(scope, 'offline_access')) {
      return undefined;
    }

    const randomToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = crypto
      .createHash('sha256')
      .update(randomToken)
      .digest('base64url');

    // 7일
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    await this.oidcRepository.insertRefreshToken({
      tokenHash,
      clientId,
      userId,
      expiresAt,
      scope,
      familyId: familyId ?? crypto.randomBytes(16).toString('base64url'),
    });

    return randomToken;
  }

  // ─────────────────────────────────────────
  // grant_type=refresh_token: 검증 + rotation
  // 실패면 이유 문자열, 성공이면 옛 토큰 행 + 새 refresh token
  // ─────────────────────────────────────────
  async rotateRefreshToken(
    ctx: RequestContext,
    refreshToken: string,
    clientId: string,
  ) {
    const tokenHash = crypto
      .createHash('sha256')
      .update(refreshToken)
      .digest('base64url');

    // 1. 존재
    const row = await this.oidcReader.getRefreshTokenByHash(tokenHash);
    if (!row) return 'refresh_token_not_found';

    // 2. 이 토큰을 받은 client 와 지금 요청한 client 가 같은지
    if (row.clientId !== clientId) return 'client_mismatch';

    // 3. 이미 교환된 토큰이 또 옴 = 도난 신호 → 이 로그인의 토큰 전부 폐기
    if (row.usedAt) {
      this.appLogger.warn(ctx, 'refresh token 재사용 감지 → 계열 폐기', {
        clientId,
        familyId: row.familyId,
      });
      await this.oidcRepository.revokeRefreshTokenFamily(row.familyId);
      return 'refresh_token_reused';
    }

    // 4. 안 썼는데 폐기됨 = 계열 폐기 등으로 이미 죽은 토큰. 거절만
    if (row.revoked) return 'refresh_token_revoked';

    // 5. 만료 = 정상 수명 끝. 거절만
    if (row.expiresAt.getTime() <= Date.now()) return 'refresh_token_expired';

    // 6. 사용 처리 (원자적). 1~5 를 동시에 통과한 다른 요청이 먼저 썼으면 0행 → 재사용으로 본다
    const marked = await this.oidcRepository.markRefreshTokenUsed(tokenHash);
    if (!marked) {
      this.appLogger.warn(ctx, 'refresh token 동시 사용 감지 → 계열 폐기', {
        clientId,
        familyId: row.familyId,
      });
      await this.oidcRepository.revokeRefreshTokenFamily(row.familyId);
      return 'refresh_token_reused';
    }

    // 7. 같은 family 로 새 토큰
    const newRefreshToken = await this.issueRefreshToken({
      clientId: row.clientId,
      userId: row.userId,
      scope: row.scope,
      familyId: row.familyId,
    });

    return { row, newRefreshToken };
  }

  // ─────────────────────────────────────────
  // 동의 (단계 8)
  // ─────────────────────────────────────────

  // 동의 화면을 보여줘야 하나?
  // 자사 client(skipConsent) 이거나, 저장된 동의가 요청 scope 를 다 덮으면 안 물어본다
  async needsConsent(clientId: string, userId: string, scope: string) {
    const client = await this.oidcReader.getClient(clientId);
    if (client?.skipConsent) return false;

    const consent = await this.oidcReader.getConsent(userId, clientId);
    if (!consent) return true;

    const granted = splitScope(consent.scope);
    const allGranted = splitScope(scope).every((s) => granted.includes(s));

    // 다 허락밭았으면 동의 필요없으니 false로 리턴
    return !allGranted;
  }

  // 검사 통과한 /authorize 요청 → 서명된 동의 화면 URL
  makeConsentUrl(query: AuthorizeQueryDto, userId: string) {
    const params: Record<string, string> = {};

    for (const key of CONSENT_QUERY_KEYS) {
      const value = query[key];
      if (value !== undefined) params[key] = value;
    }

    // 유효기간 10분
    params.exp = String(
      Math.floor(Date.now() / 1000) + CONSENT_URL_TTL_SECONDS,
    );

    const url = new URL('/consent', env.WEB_URL);

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set('sig', signConsentParams(params, userId));

    return url.toString();
  }

  // 동의 화면이 돌려준 쿼리 → 서명·만료 확인 → 원래 /authorize 요청
  verifyConsentQuery(oauthQuery: string, userId: string) {
    const search = new URLSearchParams(oauthQuery);
    const sig = search.get('sig');
    const exp = search.get('exp');
    if (!sig || !exp) return 'missing_signature';

    const params: Record<string, string> = {};
    for (const key of CONSENT_QUERY_KEYS) {
      const value = search.get(key);
      if (value !== null) params[key] = value;
    }
    params.exp = exp;

    // 길이가 다르면 timingSafeEqual 이 throw 하니까 먼저 거른다
    const expected = Buffer.from(signConsentParams(params, userId));
    const received = Buffer.from(sig);
    if (
      expected.length !== received.length ||
      !crypto.timingSafeEqual(expected, received)
    ) {
      return 'bad_signature';
    }

    if (Number(exp) <= Math.floor(Date.now() / 1000)) return 'consent_expired';

    // 서명이 맞으면 우리가 만든 값 그대로라 AuthorizeQueryDto 모양
    return params as unknown as AuthorizeQueryDto;
  }

  // [허용]/[거부] 처리. 성공하면 RP 로 보낼 주소+파라미터, 실패하면 이유 문자열
  async decideConsent(
    ctx: RequestContext,
    body: ConsentBodyDto,
    userId: string,
    authTime: Date, // 세션의 로그인 시각 → code·id_token 의 auth_time
  ) {
    const query = this.verifyConsentQuery(body.oauth_query, userId);
    if (typeof query === 'string') {
      this.appLogger.warn(ctx, '동의 요청 서명 확인 실패', { reason: query });
      return query;
    }

    // 10분 사이 client 가 지워졌거나 redirect_uri 가 빠졌을 수 있어서 한 번 더
    const valid = await this.validateAuthorizeRequest(ctx, query);
    if (typeof valid === 'string') return valid;

    if (!body.accept) {
      return {
        redirectUri: query.redirect_uri,
        params: { error: 'access_denied', state: query.state },
      };
    }

    // 허락한 scope 는 요청 scope 안에서만, openid 는 꼭
    const requested = splitScope(valid.scope);
    const picked = splitScope(body.scope);
    if (
      !picked.includes('openid') ||
      !picked.every((s) => requested.includes(s))
    ) {
      this.appLogger.warn(ctx, '허락한 scope 가 요청 범위를 벗어남', {
        requested: valid.scope,
        picked: body.scope,
      });
      return 'invalid_scope';
    }
    // 요청 순서대로 맞춰 둔다 ('openid email profile' 처럼)
    const grantedScope = requested.filter((s) => picked.includes(s)).join(' ');

    // 저장은 예전 동의 + 이번 동의 (예전에 허락한 걸 잃지 않게)
    const prev = await this.oidcReader.getConsent(userId, query.client_id);
    const merged = [...new Set([...splitScope(prev?.scope), ...picked])];
    await this.oidcRepository.upsertConsent(
      userId,
      query.client_id,
      merged.join(' '),
    );

    const code = await this.issueAuthorizationCode({
      clientId: query.client_id,
      userId,
      redirectUri: query.redirect_uri,
      scope: grantedScope, // 토큰 scope = 이번에 허락받은 것
      nonce: query.nonce,
      codeChallenge: valid.codeChallenge,
      authTime, // 세션의 로그인 시각 (동의한 시각 아님)
    });

    return {
      redirectUri: query.redirect_uri,
      params: { code, state: query.state },
    };
  }

  // ─────────────────────────────────────────
  // /token client 인증
  // ─────────────────────────────────────────
  async authenticateClient(clientId: string, clientSecret: string) {
    const RPClient = await this.oidcReader.getClient(clientId);

    if (!RPClient) return 'unknown_client';

    // bcrypt.compare 가 받은 원문을 저장된 해시의 salt 로 다시 해시해 비교한다 (상수시간 비교 포함)
    const same = await bcrypt.compare(clientSecret, RPClient.clientSecretHash);

    if (!same) return 'secret_mismatch';

    return RPClient;
  }

  async validateCode(
    code: string,
    clientId: string,
    redirectUri: string,
    codeVerifier: string,
  ): Promise<OidcAuthorizationCodesRow | string> {
    const codeHash = crypto
      .createHash('sha256')
      .update(code)
      .digest('base64url');

    const authCode = await this.oidcReader.getCodeByHash(codeHash);
    if (!authCode) return 'code_not_found';

    // 만료
    const expiresAtMs = authCode.expiresAt.getTime();
    const nowMs = Date.now();
    if (expiresAtMs <= nowMs) {
      return 'code_expired';
    }
    // 4. 이미 씀   → 'code_already_used'
    if (authCode.usedAt) {
      return 'code_already_used';
    }
    // 5. client    → 'client_mismatch'
    if (clientId !== authCode.clientId) return 'client_mismatch';
    // 6. redirect  → 'redirect_uri_mismatch'
    if (redirectUri !== authCode.redirectUri) return 'redirect_uri_mismatch';
    // 7. PKCE      → 'pkce_mismatch'
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    if (codeChallenge !== authCode.codeChallenge) return 'pkce_mismatch';

    // 8. 사용 처리 → 검사를 다 통과한 뒤, 토큰 만들기 전에.
    // 동시에 온 다른 요청이 먼저 썼으면(4번은 둘 다 통과) 여기서 걸린다
    const marked = await this.oidcRepository.markCodeUsed(codeHash);
    if (!marked) return 'code_already_used';

    return authCode;
  }

  // id_token 발급 (단계 5)
  async issueIdToken(authCode: OidcAuthorizationCodesRow): Promise<string> {
    const signingKey = await this.oidcReader.getSigningKey();
    if (!signingKey) throw new Error('서명 키 없음');

    const user = await this.usersReader.getUser(authCode.userId);

    if (!user) throw new Error('사용자 없음');

    const now = Math.floor(Date.now() / 1000);

    const claims = scopeToClaims(authCode.scope, user);

    // 서명해서 리턴
    return new jose.SignJWT({
      nonce: authCode.nonce ?? undefined,
      auth_time: Math.floor(authCode.authTime.getTime() / 1000),
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: signingKey.kid })
      .setIssuer(env.OIDC_ISSUER)
      .setSubject(authCode.userId)
      .setAudience(authCode.clientId)
      .setIssuedAt(now)
      .setExpirationTime(now + 15 * 60)
      .sign(signingKey.privateKey);
  }

  // accessToken발급. code 교환 때는 code 행, refresh 때는 refresh token 행이 들어온다
  async issueAccessToken(authCode: AccessTokenSubject) {
    const signingKey = await this.oidcReader.getSigningKey();
    if (!signingKey) throw new Error('서명 키 없음');

    const now = Math.floor(Date.now() / 1000);

    return new jose.SignJWT({
      client_id: authCode.clientId, // ① 바뀜: nonce, auth_time 대신
      scope: authCode.scope, // ①
    })
      .setProtectedHeader({ alg: 'RS256', kid: signingKey.kid, typ: 'at+jwt' }) // at+jwt는 이건 accesstoken이다 라는 표시임
      .setIssuer(env.OIDC_ISSUER)
      .setSubject(authCode.userId)
      .setAudience(authCode.clientId)
      .setIssuedAt(now)
      .setExpirationTime(now + 15 * 60)
      .setJti(crypto.randomUUID()) // 토큰마다 붙이는 고유 번호
      .sign(signingKey.privateKey);
  }

  async getUserInfo(accessToken: string) {
    const jwks = jose.createLocalJWKSet(await this.oidcReader.getPublicKeys());

    try {
      const { payload } = await jose.jwtVerify<AccessTokenPayload>(
        accessToken,
        jwks,
        {
          issuer: env.OIDC_ISSUER,
          algorithms: ['RS256'],
          typ: 'at+jwt', // access token 인것을 보장해줌
        },
      );

      if (!payload.sub) return 'missing_sub';

      const audClientId = Array.isArray(payload.aud)
        ? payload.aud[0]
        : payload.aud;

      if (!audClientId) return 'missing_aud';

      const client = await this.oidcReader.getClient(audClientId);

      if (!client) return 'unknown_client';

      const user = await this.usersReader.getUser(payload.sub);

      if (!user) return 'user_not_found';

      const claims = scopeToClaims(payload.scope, user);

      return { sub: payload.sub, ...claims };
    } catch {
      return 'token_verify_failed';
    }
  }

  // ─────────────────────────────────────────
  // RP-Initiated Logout (단계 9)
  // 실패(redirect 하면 안 되는 경우)는 이유 문자열, 아니면 EndSessionDecision
  // ─────────────────────────────────────────
  async decideEndSession(
    ctx: RequestContext,
    params: EndSessionDto,
  ): Promise<
    | EndSessionDecision
    | 'client_mismatch'
    | 'client_Unregistered'
    | 'post_logout_redirect_uri_mismatch'
  > {
    const hint = params.id_token_hint
      ? await this.verifyIdTokenHint(params.id_token_hint)
      : 'no_hint';

    // hint 가 없거나 못 믿으면 어느 client 인지 모름 → 확인 화면으로. RP 주소는 비교할 목록이 없어 버린다 (9-5·9-6)
    if (typeof hint === 'string') {
      if (params.id_token_hint) {
        this.appLogger.warn(ctx, 'end_session id_token_hint 거절', {
          reason: hint,
        });
      }
      return { kind: 'confirm' };
    }

    // client_id 를 같이 보냈는데 hint 와 다르면 요청이 이상한 것 → hint 없음 취급 말고 에러
    if (params.client_id !== undefined && params.client_id !== hint.clientId) {
      this.appLogger.warn(ctx, 'end_session client_id ≠ hint aud', {
        clientId: params.client_id,
        aud: hint.clientId,
      });
      return 'client_mismatch';
    }

    const client = await this.oidcReader.getClient(hint.clientId);
    if (!client) {
      this.appLogger.warn(ctx, 'end_session 등록되지 않은 client', {
        clientId: hint.clientId,
      });
      return 'client_Unregistered';
    }

    const uri = params.post_logout_redirect_uri;
    // 오픈 리다이렉트 방지: 등록값과 정확 일치만 (9-5)
    if (uri !== undefined && !client.postLogoutRedirectUris.includes(uri)) {
      this.appLogger.warn(ctx, '등록되지 않은 post_logout_redirect_uri', {
        clientId: client.clientId,
        uri,
      });
      return 'post_logout_redirect_uri_mismatch';
    }

    return { kind: 'logout', userId: hint.sub, redirectUri: uri };
  }

  // id_token_hint 검증: 우리 키 서명 + iss. exp 는 안 본다 — 만료된 id_token 으로도 로그아웃할 수 있어야 해서 (9-7)
  // 그래서 jwtVerify(exp 검사함) 대신 compactVerify 로 서명만 확인하고 claim 은 직접 본다
  private async verifyIdTokenHint(hint: string) {
    const jwks = jose.createLocalJWKSet(await this.oidcReader.getPublicKeys());

    let payload: jose.JWTPayload;
    try {
      const verified = await jose.compactVerify(hint, jwks, {
        algorithms: ['RS256'],
      });
      // access token 도 우리 키로 서명돼 있다 → id_token 만 받는다
      if (verified.protectedHeader.typ === 'at+jwt') return 'not_id_token';
      payload = JSON.parse(new TextDecoder().decode(verified.payload));
    } catch {
      return 'token_verify_failed';
    }

    if (payload.iss !== env.OIDC_ISSUER) return 'issuer_mismatch';
    if (typeof payload.sub !== 'string' || !payload.sub) return 'missing_sub';

    // 우리 id_token 의 aud 는 client 하나
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    const clientId = aud.length === 1 ? aud[0] : undefined;
    if (typeof clientId !== 'string' || !clientId) return 'bad_aud';

    return { sub: payload.sub, clientId };
  }

  async revokeConsent(userId: string, clientId: string) {
    // 동의를 거두면 그 client 가 들고 있는 refresh token 도 같이 죽인다.
    await this.oidcRepository.deleteConsentAndRevokeTokens(userId, clientId);
  }
}
