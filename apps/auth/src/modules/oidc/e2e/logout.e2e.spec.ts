import 'dotenv/config';

import { env } from '@/config/oidc-config';
import { DATABASE, type Database } from '@/database/database.types';
import { session, user } from '@/database/schema';
import type { INestApplication } from '@nestjs/common';
import * as crypto from 'crypto';
import { eq } from 'drizzle-orm';
import * as jose from 'jose';
import request from 'supertest';
import { OidcReader } from '../readers/oidc.reader';
import {
  CLIENT_ID,
  CLIENT_SECRET,
  closeTestApp,
  createLoggedInUser,
  createPkce,
  createTestApp,
  postToken,
  REDIRECT_URI,
  WEB_URL,
} from './helpers';

// seed-oidc-client.ts 가 테스트 RP(shop) 에 등록하는 값
const POST_LOGOUT_URI = 'http://localhost:4000/logged-out';

// RP-Initiated Logout 1.0 — /end_session (단계 9 조각 ④)
describe('OIDC end_session (e2e)', () => {
  let app: INestApplication;
  let db: Database;

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  // 새 사용자로 로그인 → code → 토큰. 그 사용자의 쿠키와 id_token 을 돌려준다
  async function loginAndGetTokens(scope = 'openid email profile') {
    const { userId, cookie } = await createLoggedInUser(app);
    const { codeChallenge, codeVerifier } = createPkce();
    const res = await request(app.getHttpServer())
      .get('/api/oidc/authorize')
      .set('Cookie', cookie)
      .query({
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        response_type: 'code',
        scope,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
    expect(res.status).toBe(302);
    const code = new URL(res.headers.location).searchParams.get('code')!;
    const tokenRes = await postToken(app, code, codeVerifier, REDIRECT_URI);
    expect(tokenRes.status).toBe(200);
    return {
      userId,
      cookie,
      idToken: tokenRes.body.id_token as string,
      accessToken: tokenRes.body.access_token as string,
      refreshToken: tokenRes.body.refresh_token as string | undefined,
    };
  }

  // 우리 서명 키로 직접 만든 id_token (만료·다른 iss 등을 흉내)
  async function signIdToken(claims: {
    sub: string;
    aud?: string;
    iss?: string;
    iat: number;
    exp: number;
  }) {
    const key = (await app.get(OidcReader).getSigningKey())!;
    return new jose.SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: key.kid })
      .setIssuer(claims.iss ?? env.OIDC_ISSUER)
      .setSubject(claims.sub)
      .setAudience(claims.aud ?? CLIENT_ID)
      .setIssuedAt(claims.iat)
      .setExpirationTime(claims.exp)
      .sign(key.privateKey);
  }

  function endSession(query: Record<string, string>, cookie?: string) {
    const req = request(app.getHttpServer())
      .get('/api/oidc/end_session')
      .query(query);
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  function endSessionPost(body: Record<string, string>, cookie?: string) {
    const req = request(app.getHttpServer())
      .post('/api/oidc/end_session')
      .type('form');
    if (cookie) req.set('Cookie', cookie);
    return req.send(body);
  }

  async function getSession(cookie: string) {
    const token = cookie.slice('idp_session='.length);
    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('base64url');
    const [row] = await db
      .select()
      .from(session)
      .where(eq(session.tokenHash, tokenHash));
    return row;
  }

  // 세션이 살아 있으면 /authorize 가 code 를, 아니면 로그인 화면을 준다
  async function authorizeLocation(cookie: string) {
    const res = await request(app.getHttpServer())
      .get('/api/oidc/authorize')
      .set('Cookie', cookie)
      .query({
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        response_type: 'code',
        scope: 'openid',
        code_challenge: createPkce().codeChallenge,
        code_challenge_method: 'S256',
      });
    expect(res.status).toBe(302);
    const url = new URL(res.headers.location);
    return `${url.origin}${url.pathname}`;
  }

  function expectWebRedirect(res: request.Response, path: string) {
    expect(res.status).toBe(302);
    const url = new URL(res.headers.location);
    expect(`${url.origin}${url.pathname}`).toBe(
      `${new URL(WEB_URL).origin}${path}`,
    );
    // hint 를 못 믿으면 RP 주소·state 는 버린다 (9-6)
    expect(url.search).toBe('');
  }

  // Set-Cookie 로 idp_session 을 지우는지 (빈 값 + 과거 만료 + 구울 때와 같은 속성이어야 브라우저가 지움)
  // Secure 는 확인 못 함: 테스트 issuer 가 localhost 라 일부러 안 붙인다 (session-cookie.ts)
  function clearedCookie(res: request.Response) {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    const line = raw?.find((c) => c.startsWith('idp_session='));
    if (!line) return false;
    expect(line).toMatch(/^idp_session=;/);
    expect(line).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect(line).toMatch(/Path=\//i);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Lax/i);
    return true;
  }

  it('1. discovery 에 end_session_endpoint', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/oidc/.well-known/openid-configuration',
    );

    expect(res.body.end_session_endpoint).toBe(
      `${env.OIDC_ISSUER}/end_session`,
    );
  });

  it('2. hint 없음 → web /logout(확인 화면) 302, 세션 그대로, uri·state 버림', async () => {
    const { cookie } = await loginAndGetTokens();

    const res = await endSession(
      { post_logout_redirect_uri: POST_LOGOUT_URI, state: 's1' },
      cookie,
    );

    expectWebRedirect(res, '/logout');
    expect(clearedCookie(res)).toBe(false);
    expect((await getSession(cookie)).revokedAt).toBeNull();
  });

  it('3. 깨진 hint(형식·서명·iss·access token) → web /logout, 세션 그대로', async () => {
    const { cookie, idToken, accessToken, userId } = await loginAndGetTokens();
    const now = Math.floor(Date.now() / 1000);

    // 서명 한 글자 바꿈
    const [h, p, s] = idToken.split('.');
    const tampered = `${h}.${p}.${s[0] === 'A' ? 'B' : 'A'}${s.slice(1)}`;
    // 다른 키로 서명
    const { privateKey } = await jose.generateKeyPair('RS256');
    const otherKey = await new jose.SignJWT({})
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(env.OIDC_ISSUER)
      .setSubject(userId)
      .setAudience(CLIENT_ID)
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .sign(privateKey);
    // 우리 키지만 iss 가 다름
    const wrongIss = await signIdToken({
      sub: userId,
      iss: 'https://evil.example',
      iat: now,
      exp: now + 600,
    });

    for (const hint of [
      'not-a-jwt',
      tampered,
      otherKey,
      wrongIss,
      accessToken, // id_token 이 아님 (typ at+jwt)
    ]) {
      const res = await endSession(
        {
          id_token_hint: hint,
          post_logout_redirect_uri: POST_LOGOUT_URI,
          state: 's1',
        },
        cookie,
      );
      expectWebRedirect(res, '/logout');
      expect(clearedCookie(res)).toBe(false);
    }
    expect((await getSession(cookie)).revokedAt).toBeNull();
  });

  it('4. 유효 hint + 등록된 uri + state → uri?state= 로 302, 세션 폐기·쿠키 삭제, 이후 /authorize 는 로그인 화면', async () => {
    const { cookie, idToken } = await loginAndGetTokens();
    expect(await authorizeLocation(cookie)).toBe(REDIRECT_URI);

    const res = await endSession(
      {
        id_token_hint: idToken,
        post_logout_redirect_uri: POST_LOGOUT_URI,
        state: 'st-123',
      },
      cookie,
    );

    expect(res.status).toBe(302);
    const url = new URL(res.headers.location);
    expect(`${url.origin}${url.pathname}`).toBe(POST_LOGOUT_URI);
    expect(url.searchParams.get('state')).toBe('st-123');
    expect(clearedCookie(res)).toBe(true);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
    expect(await authorizeLocation(cookie)).toBe(
      `${new URL(WEB_URL).origin}/login`,
    );
  });

  it('5. 만료된 hint 도 받는다 (9-7)', async () => {
    const { cookie, userId } = await loginAndGetTokens();
    const now = Math.floor(Date.now() / 1000);
    const expired = await signIdToken({
      sub: userId,
      iat: now - 7200,
      exp: now - 3600,
    });

    const res = await endSession(
      { id_token_hint: expired, post_logout_redirect_uri: POST_LOGOUT_URI },
      cookie,
    );

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(POST_LOGOUT_URI);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
  });

  it('6. 유효 hint + 등록 안 된 uri → redirect 없이 에러, 세션 그대로 (9-5)', async () => {
    const { cookie, idToken } = await loginAndGetTokens();

    for (const uri of [
      'https://evil.example/phish',
      `${POST_LOGOUT_URI}/`, // 정확 일치만
      `${POST_LOGOUT_URI}?x=1`,
    ]) {
      const res = await endSession(
        { id_token_hint: idToken, post_logout_redirect_uri: uri, state: 's' },
        cookie,
      );
      expect(res.status).toBe(400);
      expect(res.headers.location).toBeUndefined();
      expect(clearedCookie(res)).toBe(false);
    }
    expect((await getSession(cookie)).revokedAt).toBeNull();
  });

  it('7. client_id 가 hint 의 aud 와 다름 → 에러 (redirect 안 함), 세션 그대로', async () => {
    const { cookie, idToken } = await loginAndGetTokens();

    const res = await endSession(
      {
        id_token_hint: idToken,
        client_id: 'some-other-client',
        post_logout_redirect_uri: POST_LOGOUT_URI,
      },
      cookie,
    );

    expect(res.status).toBe(400);
    expect(res.headers.location).toBeUndefined();
    expect((await getSession(cookie)).revokedAt).toBeNull();
  });

  it('8. client_id 가 aud 와 같으면 정상 처리', async () => {
    const { cookie, idToken } = await loginAndGetTokens();

    const res = await endSession(
      {
        id_token_hint: idToken,
        client_id: CLIENT_ID,
        post_logout_redirect_uri: POST_LOGOUT_URI,
      },
      cookie,
    );

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(POST_LOGOUT_URI);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
  });

  it('9. hint 의 sub ≠ 지금 로그인한 사람 → 세션 유지, RP 로는 보냄', async () => {
    const a = await loginAndGetTokens();
    const b = await loginAndGetTokens();

    // b 의 브라우저에 a 의 hint
    const res = await endSession(
      { id_token_hint: a.idToken, post_logout_redirect_uri: POST_LOGOUT_URI },
      b.cookie,
    );

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(POST_LOGOUT_URI);
    expect(clearedCookie(res)).toBe(false);
    expect((await getSession(b.cookie)).revokedAt).toBeNull();
    expect((await getSession(a.cookie)).revokedAt).toBeNull();
  });

  it('10. 유효 hint, uri 없음 → web /logout/done, 세션 폐기', async () => {
    const { cookie, idToken } = await loginAndGetTokens();

    const res = await endSession({ id_token_hint: idToken }, cookie);

    expectWebRedirect(res, '/logout/done');
    expect(clearedCookie(res)).toBe(true);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
  });

  it('11. 유효 hint, 세션 쿠키 없음 → 폐기할 것 없이 RP 로', async () => {
    const { cookie, idToken } = await loginAndGetTokens();

    const res = await endSession({
      id_token_hint: idToken,
      post_logout_redirect_uri: POST_LOGOUT_URI,
    });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(POST_LOGOUT_URI);
    expect((await getSession(cookie)).revokedAt).toBeNull();
  });

  it('12. POST(form) → 같은 파라미터로 GET end_session 에 303, POST 자체는 세션 안 건드림', async () => {
    const { cookie, idToken } = await loginAndGetTokens();
    const body = {
      id_token_hint: idToken,
      post_logout_redirect_uri: POST_LOGOUT_URI,
      state: 'post-state',
      client_id: CLIENT_ID,
    };

    // 다른 사이트의 form POST 엔 Lax 쿠키가 안 실린다 → POST 에선 처리하지 않고 GET 으로 넘긴다
    const res = await endSessionPost(body, cookie);

    expect(res.status).toBe(303);
    const url = new URL(res.headers.location);
    expect(`${url.origin}${url.pathname}`).toBe(
      `${env.OIDC_ISSUER}/end_session`,
    );
    expect(Object.fromEntries(url.searchParams)).toEqual(body);
    expect(clearedCookie(res)).toBe(false);
    expect((await getSession(cookie)).revokedAt).toBeNull();

    // 보낸 것만 싣는다
    const onlyState = await endSessionPost({ state: 's' });
    expect(onlyState.status).toBe(303);
    expect(
      Object.fromEntries(new URL(onlyState.headers.location).searchParams),
    ).toEqual({ state: 's' });

    // 그 GET 을 (쿠키 실린 채) 따라가면 로그아웃
    const follow = await request(app.getHttpServer())
      .get(`${url.pathname}${url.search}`) // issuer 경로 = /api/oidc
      .set('Cookie', cookie);
    expect(follow.status).toBe(302);
    expect(new URL(follow.headers.location).searchParams.get('state')).toBe(
      'post-state',
    );
    expect(clearedCookie(follow)).toBe(true);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
  });

  it('13. 로그아웃해도 refresh token 은 그대로 쓸 수 있다 (9-8)', async () => {
    const { cookie, idToken, refreshToken } = await loginAndGetTokens(
      'openid email profile offline_access',
    );
    expect(refreshToken).toBeDefined();

    const out = await endSession({ id_token_hint: idToken }, cookie);
    expect(out.status).toBe(302);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();

    const res = await request(app.getHttpServer())
      .post('/api/oidc/token')
      .auth(CLIENT_ID, CLIENT_SECRET)
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeDefined();
  });

  it('14. 밴된 사용자의 세션도 hint 가 맞으면 행 폐기 + 쿠키 삭제 (밴이 풀려도 안 살아남)', async () => {
    const { cookie, idToken, userId } = await loginAndGetTokens();
    await db
      .update(user)
      .set({ bannedAt: new Date() })
      .where(eq(user.id, userId));

    const res = await endSession(
      { id_token_hint: idToken, post_logout_redirect_uri: POST_LOGOUT_URI },
      cookie,
    );

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(POST_LOGOUT_URI);
    expect(clearedCookie(res)).toBe(true);
    expect((await getSession(cookie)).revokedAt).not.toBeNull();
  });

  it('15. 만료된 세션도 hint 가 맞으면 행 폐기 + 쿠키 삭제 (연장 안 함)', async () => {
    const { cookie, idToken } = await loginAndGetTokens();
    const expiredAt = new Date(Date.now() - 1000);
    const token = cookie.slice('idp_session='.length);
    await db
      .update(session)
      .set({ expiresAt: expiredAt })
      .where(
        eq(
          session.tokenHash,
          crypto.createHash('sha256').update(token).digest('base64url'),
        ),
      );

    const res = await endSession({ id_token_hint: idToken }, cookie);

    expectWebRedirect(res, '/logout/done');
    expect(clearedCookie(res)).toBe(true);
    const row = await getSession(cookie);
    expect(row.revokedAt).not.toBeNull();
    expect(row.expiresAt.getTime()).toBe(expiredAt.getTime());
  });
});
