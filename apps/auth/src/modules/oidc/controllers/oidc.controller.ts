import { AppLogger, RequestContext } from '@/common/logger';
import { createRequestContext } from '@/common/request-context/util';
import { env } from '@/config/oidc-config';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { clearSessionCookie } from '../../auth/utils/session-cookie';
import { AuthorizeQueryDto } from '../dto/authorize-query.dto';
import { ConsentBodyDto, ConsentResDto } from '../dto/consent.dto';
import { EndSessionDto } from '../dto/end-session.dto';
import { OAuthErrorRes } from '../dto/oauth-error.dto';
import { TokenRequestDto, TokenResDto } from '../dto/token.dto';
import { UserInfoResDto } from '../dto/userinfo.dto';
import { OidcService } from '../services/oidc.service';

// end_session 이 받는 파라미터 (POST → GET 으로 옮길 때 이것만 싣는다)
const END_SESSION_PARAMS = [
  'id_token_hint',
  'post_logout_redirect_uri',
  'state',
  'client_id',
] as const;

@Controller('oidc')
export class OidcController {
  constructor(
    private readonly oidcService: OidcService,
    private readonly appLogger: AppLogger,
  ) {
    this.appLogger.setContext(OidcController.name);
  }
  @Get('.well-known/openid-configuration')
  getOidc() {
    return {
      issuer: env.OIDC_ISSUER,
      authorization_endpoint: `${env.OIDC_ISSUER}/authorize`,
      token_endpoint: `${env.OIDC_ISSUER}/token`,
      userinfo_endpoint: `${env.OIDC_ISSUER}/userinfo`,
      jwks_uri: `${env.OIDC_ISSUER}/jwks`,
      end_session_endpoint: `${env.OIDC_ISSUER}/end_session`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic'],
    };
  }

  @Get('jwks')
  getJwks() {
    return this.oidcService.getPublicKeys();
  }

  @Get('authorize')
  async authorize(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: AuthorizeQueryDto,
  ) {
    const ctx = createRequestContext(req);
    const result = await this.oidcService.authorize(ctx, query);

    // redirect_uri 를 아직 못 믿으니 IdP 가 직접 응답
    if (result === 'client_Unregistered') {
      throw new BadRequestException('OIDC 클라이언트를 찾을 수 없습니다.');
    }
    if (result === 'redirect_uri_mismatch') {
      throw new BadRequestException('redirect_uri가 일치하지 않습니다.');
    }

    //  검증된 redirect_uri 로 error 를 들려 RP 에 돌려보냄
    if (typeof result === 'string') {
      return this.redirectRP(res, query.redirect_uri, {
        error: result,
        state: query.state,
      });
    }

    // prompt=none 은 다른 값과 같이 오면 invalid_request (OIDC Core §3.1.2.1)
    // prompt=login·max_age 는 아직 미구현 (SPEC 단계 9 보류 항목)
    const prompts = query.prompt?.split(' ').filter(Boolean) ?? [];
    if (prompts.includes('none') && prompts.length > 1) {
      return this.redirectRP(res, query.redirect_uri, {
        error: 'invalid_request',
        state: query.state,
      });
    }

    const current = await this.oidcService.getCurrentSession(req);

    if (!current) {
      // prompt=none 은 화면을 띄우면 안 되니 RP 에 에러로 (OIDC Core §3.1.2.6)
      if (prompts.includes('none')) {
        return this.redirectRP(res, query.redirect_uri, {
          error: 'login_required',
          state: query.state,
        });
      }
      // web 로그인 화면으로. 로그인 후 이 /authorize 주소 그대로 돌아온다
      return res.redirect(302, this.makeLoginUrl(req));
    }
    const currentUser = current.user;

    const needsConsent = await this.oidcService.needsConsent(
      query.client_id,
      currentUser.id,
      result.scope,
    );
    if (needsConsent && prompts.includes('none')) {
      return this.redirectRP(res, query.redirect_uri, {
        error: 'consent_required',
        state: query.state,
      });
    }
    // 동의가 필요하면 code 대신 web 의 동의 화면으로 (요청은 서명해서 URL 에 싣는다)
    if (needsConsent) {
      return res.redirect(
        302,
        this.oidcService.makeConsentUrl(query, currentUser.id),
      );
    }

    const code = await this.oidcService.issueAuthorizationCode({
      clientId: query.client_id,
      userId: currentUser.id,
      redirectUri: query.redirect_uri,
      scope: result.scope,
      nonce: query.nonce,
      codeChallenge: result.codeChallenge,
      authTime: current.session.authTime, // 실제로 로그인(비밀번호 확인)한 시각
    });

    return this.redirectRP(res, query.redirect_uri, {
      code,
      state: query.state,
    });
  }

  // 동의 화면(web)이 [허용]/[거부] 때 fetch 로 호출. 응답 url 로 web 이 브라우저를 옮긴다
  @HttpCode(200)
  @Post('consent')
  async consent(
    @Req() req: Request,
    @Res() res: Response<ConsentResDto | OAuthErrorRes>,
    @Body() body: ConsentBodyDto,
    @Headers('origin') origin?: string,
  ) {
    const ctx = createRequestContext(req);

    // CSRF: 서명은 "내용"만 지킨다. "누가 보냈나"는 Origin 으로 — 우리 web 에서 온 것만 받는다
    if (origin !== new URL(env.WEB_URL).origin) {
      this.appLogger.warn(ctx, 'consent_bad_origin', { origin });
      return res.status(403).json({ error: 'access_denied' });
    }

    const current = await this.oidcService.getCurrentSession(req);
    if (!current) {
      return res.status(401).json({ error: 'login_required' });
    }

    const result = await this.oidcService.decideConsent(
      ctx,
      body,
      current.user.id,
      current.session.authTime,
    );

    // 서명 깨짐·만료·scope 벗어남 등. 이유는 로그에만, 응답은 invalid_request 하나로
    if (typeof result === 'string') {
      this.appLogger.warn(ctx, 'consent_invalid', { reason: result });
      return res.status(400).json({ error: 'invalid_request' });
    }

    return res.json({
      url: this.makeRpUrl(result.redirectUri, result.params),
    });
  }

  // RP쪽에서 호출
  @HttpCode(200)
  @Post('token')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async token(
    @Req() req: Request,
    @Res() res: Response<TokenResDto | OAuthErrorRes>,
    @Body() body: TokenRequestDto,
    @Headers('authorization') authHeader?: string,
  ) {
    const ctx = createRequestContext(req);

    const { grant_type, code, redirect_uri, code_verifier } = body;

    if (!authHeader) {
      return this.invalidClient(res, ctx, 'no_authorization_header');
    }

    if (!authHeader.startsWith('Basic ')) {
      return this.invalidClient(res, ctx, 'not_basic_auth');
    }

    // 인증 헤더에서 Basic 인증 정보를 추출하기위해서 인코딩된 문자열 추출함(예: 'Basic bXlDbGllbnRJZDpteUNsaWVudFNlY3JldA==')
    const encoded = authHeader.slice('Basic '.length);

    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');

    const idx = decoded.indexOf(':');

    if (idx < 0) return this.invalidClient(res, ctx, 'no_colon');

    let clientId: string;
    let clientSecret: string;

    try {
      clientId = decodeURIComponent(decoded.slice(0, idx));
      clientSecret = decodeURIComponent(decoded.slice(idx + 1));
    } catch {
      return this.invalidClient(res, ctx, 'bad_url_encoding');
    }

    if (!clientId || !clientSecret)
      return this.invalidClient(res, ctx, 'empty_id_or_secret');

    // 실패면 이유 문자열('unknown_client' | 'secret_mismatch'), 성공이면 client 행
    const client = await this.oidcService.authenticateClient(
      clientId,
      clientSecret,
    );
    if (typeof client === 'string') {
      return this.invalidClient(res, ctx, client);
    }

    if (!grant_type) {
      this.appLogger.warn(ctx, 'invalid_request', { missing: 'grant_type' });

      return res.status(400).json({ error: 'invalid_request' });
    }

    if (grant_type === 'refresh_token') {
      return this.refreshTokenGrant(res, ctx, client.clientId, body);
    }

    if (grant_type !== 'authorization_code') {
      this.appLogger.warn(ctx, 'unsupported_grant_type');

      return res.status(400).json({ error: 'unsupported_grant_type' });
    }

    if (!code) {
      this.appLogger.warn(ctx, 'invalid_request', { missing: 'code' });

      return res.status(400).json({ error: 'invalid_request' });
    }

    if (!redirect_uri) {
      this.appLogger.warn(ctx, 'invalid_request', { missing: 'redirect_uri' });
      return res.status(400).json({ error: 'invalid_request' });
    }

    if (!code_verifier) {
      this.appLogger.warn(ctx, 'invalid_request', { missing: 'code_verifier' });
      return res.status(400).json({ error: 'invalid_request' });
    }

    // 실패면 이유 문자열(code_not_found, pkce_mismatch 등), 성공이면 code 행
    const authCode = await this.oidcService.validateCode(
      code,
      client.clientId,
      redirect_uri,
      code_verifier,
    );

    if (typeof authCode === 'string') {
      this.appLogger.warn(ctx, 'invalid_grant', { reason: authCode });

      return res.status(400).json({ error: 'invalid_grant' });
    }

    const id_token = await this.oidcService.issueIdToken(authCode);
    const access_token = await this.oidcService.issueAccessToken(authCode);
    const refresh_token = await this.oidcService.issueRefreshToken({
      clientId: client.clientId,
      userId: authCode.userId,
      scope: authCode.scope,
    });

    return res.json({
      access_token,
      token_type: 'Bearer',
      expires_in: 15 * 60, // 15분뒤 만료
      id_token,
      refresh_token,
    });
  }

  // grant_type=refresh_token. client 인증은 token() 에서 끝난 상태로 들어온다
  private async refreshTokenGrant(
    res: Response<TokenResDto | OAuthErrorRes>,
    ctx: RequestContext,
    clientId: string,
    body: TokenRequestDto,
  ) {
    if (!body.refresh_token) {
      this.appLogger.warn(ctx, 'invalid_request', { missing: 'refresh_token' });
      return res.status(400).json({ error: 'invalid_request' });
    }

    const result = await this.oidcService.rotateRefreshToken(
      ctx,
      body.refresh_token,
      clientId,
    );

    if (typeof result === 'string') {
      this.appLogger.warn(ctx, 'invalid_grant', { reason: result });
      return res.status(400).json({ error: 'invalid_grant' });
    }

    const access_token = await this.oidcService.issueAccessToken(result.row);

    // id_token 은 안 준다: refresh 응답의 id_token 은 선택(OIDC Core §12.2)이고,
    // 주려면 원래 로그인의 auth_time 이 필요한데 refresh token 행에 없다
    return res.json({
      access_token,
      token_type: 'Bearer',
      expires_in: 15 * 60,
      refresh_token: result.newRefreshToken,
      scope: result.row.scope,
    });
  }

  @Get('/userinfo')
  async userInfo(
    @Req() req: Request,
    @Res() res: Response<UserInfoResDto | OAuthErrorRes>,
    @Headers('authorization') auth?: string,
  ) {
    const ctx = createRequestContext(req);

    const m = auth?.match(/^Bearer\s+(.+)$/i);

    if (!m?.[1]) return this.bearerUnauthorized(res, ctx, 'no_bearer_token');

    const userInfo = await this.oidcService.userInfo(m[1]);

    if (typeof userInfo === 'string') {
      return this.bearerUnauthorized(res, ctx, userInfo, 'invalid_token');
    }

    return res.json(userInfo);
  }

  @Delete('consents/:clientId')
  async revokeConsent(
    @Req() req: Request,
    @Res() res: Response,
    @Param('clientId') clientId: string,
  ) {
    const ctx = createRequestContext(req);

    // CSRF 체크: Origin 이 서버와 다르면 403
    const origin = req.headers['origin'];
    if (origin !== new URL(env.WEB_URL).origin) {
      this.appLogger.warn(ctx, 'csrf_detected', { origin });
      return res.status(403).json({ error: 'access_denied' });
    }

    const currentUser = (await this.oidcService.getCurrentSession(req))?.user;
    if (!currentUser) return res.status(401).json({ error: 'login_required' });

    await this.oidcService.revokeConsent(currentUser.id, clientId);
    return res.status(204).send();
  }

  // ─────────────────────────────────────────
  // RP-Initiated Logout 1.0. RP 가 브라우저를 보낸다 (GET 링크 또는 POST form → GET)
  // ─────────────────────────────────────────
  @Get('end_session')
  endSessionGet(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: EndSessionDto,
  ) {
    return this.endSession(req, res, query);
  }

  // POST 는 여기서 처리하지 않고 같은 파라미터로 GET 에 다시 보낸다 (303 = 다음 요청은 GET).
  // RP 가 다른 사이트에서 form 을 POST 하면 브라우저가 SameSite=Lax 세션 쿠키를 빼고 보내서
  // 여기선 세션을 못 찾는다. 최상위 GET 이동에는 Lax 쿠키가 실리니 GET 에서 처리한다
  @Post('end_session')
  endSessionPost(@Res() res: Response, @Body() body: EndSessionDto) {
    const url = new URL(`${env.OIDC_ISSUER}/end_session`);
    for (const key of END_SESSION_PARAMS) {
      const value = body[key];
      if (value !== undefined) url.searchParams.set(key, value);
    }
    return res.redirect(303, url.toString());
  }

  private async endSession(req: Request, res: Response, params: EndSessionDto) {
    const ctx = createRequestContext(req);
    const result = await this.oidcService.endSession(ctx, params, req);

    // hint 는 믿을 수 있는데 요청이 틀림 → /authorize 와 같이 redirect 없이 IdP 가 직접 응답
    if (result === 'client_Unregistered') {
      throw new BadRequestException('OIDC 클라이언트를 찾을 수 없습니다.');
    }
    if (result === 'client_mismatch') {
      throw new BadRequestException(
        'client_id가 id_token_hint와 일치하지 않습니다.',
      );
    }
    if (result === 'post_logout_redirect_uri_mismatch') {
      throw new BadRequestException(
        'post_logout_redirect_uri가 일치하지 않습니다.',
      );
    }

    // hint 없음·못 믿음 → web 확인 화면("로그아웃할까요?"). 세션 그대로, RP 주소·state 버림 (9-6)
    if (result.kind === 'confirm') {
      return res.redirect(302, new URL('/logout', env.WEB_URL).toString());
    }

    if (result.revoked) clearSessionCookie(res);

    if (result.redirectUri) {
      return this.redirectRP(res, result.redirectUri, { state: params.state });
    }
    return res.redirect(302, new URL('/logout/done', env.WEB_URL).toString());
  }

  // web 로그인 화면 주소. return_to = 지금 받은 /authorize 주소 그대로 (쿼리 원문 유지 — DTO 는 모르는 값을 버려서)
  // return_to 가 우리 /authorize 로 시작하는지는 그 값으로 이동하는 쪽(web)이 검사한다
  private makeLoginUrl(req: Request) {
    const idx = req.originalUrl.indexOf('?');
    const search = idx >= 0 ? req.originalUrl.slice(idx) : '';
    const url = new URL('/login', env.WEB_URL);
    url.searchParams.set('return_to', `${env.OIDC_ISSUER}/authorize${search}`);
    return url.toString();
  }

  private redirectRP(
    res: Response,
    redirectUri: string,
    params: Record<string, string | undefined>,
  ) {
    return res.redirect(302, this.makeRpUrl(redirectUri, params));
  }

  // redirect_uri 에 code/error/state 를 붙인 주소 (302 로 보내거나, consent 처럼 JSON 으로 주거나)
  private makeRpUrl(
    redirectUri: string,
    params: Record<string, string | undefined>,
  ) {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    return url.toString();
  }

  private invalidClient(res: Response, ctx: RequestContext, reason?: string) {
    this.appLogger.warn(ctx, 'invalid_client', { reason });
    res.setHeader('WWW-Authenticate', 'Basic realm="OIDC"');
    return res.status(401).json({ error: 'invalid_client' });
  }

  private bearerUnauthorized(
    res: Response,
    ctx: RequestContext,
    reason: string,
    error?: 'invalid_token',
  ) {
    this.appLogger.warn(ctx, 'userinfo_unauthorized', { reason });

    res.setHeader(
      'WWW-Authenticate',
      error ? `Bearer error="${error}"` : 'Bearer',
    );
    return res.status(401).json(error ? { error } : {});
  }
}
