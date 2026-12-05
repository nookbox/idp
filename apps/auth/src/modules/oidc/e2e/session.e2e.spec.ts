import 'dotenv/config';

import { env } from '@/config/oidc-config';
import { DATABASE, type Database } from '@/database/database.types';
import { oidcClients, session, user } from '@/database/schema';
import type { INestApplication } from '@nestjs/common';
import * as crypto from 'crypto';
import { eq } from 'drizzle-orm';
import * as jose from 'jose';
import request from 'supertest';
import {
  CLIENT_ID,
  closeTestApp,
  createLoggedInUser,
  createPkce,
  createTestApp,
  postToken,
  REDIRECT_URI,
  WEB_URL,
} from './helpers';

const DAY = 24 * 60 * 60 * 1000;

// /authorize 가 IdP 세션 쿠키로 "로그인한 사람"을 찾는지 (단계 9 조각 ③)
describe('/authorize 세션 (e2e)', () => {
  let app: INestApplication;
  let db: Database;

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  function authorizeQuery(extra: Record<string, string> = {}) {
    return {
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid email profile',
      state: 'state-xyz',
      code_challenge: createPkce().codeChallenge,
      code_challenge_method: 'S256',
      ...extra,
    };
  }

  function authorize(cookie?: string, extra: Record<string, string> = {}) {
    const req = request(app.getHttpServer())
      .get('/api/oidc/authorize')
      .query(authorizeQuery(extra));
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  // 쿠키 값 → DB 세션 행 조건 (원문은 쿠키에만, DB 엔 해시)
  function sessionWhere(cookie: string) {
    const token = cookie.slice('idp_session='.length);
    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('base64url');
    return eq(session.tokenHash, tokenHash);
  }

  async function getSession(cookie: string) {
    const [row] = await db.select().from(session).where(sessionWhere(cookie));
    return row;
  }

  function expectLoginRedirect(res: request.Response) {
    expect(res.status).toBe(302);
    const location = new URL(res.headers.location);
    expect(`${location.origin}${location.pathname}`).toBe(
      `${new URL(WEB_URL).origin}/login`,
    );
    return location;
  }

  it('1. 쿠키 없음 → web /login 으로 302, return_to 는 원래 /authorize 주소 그대로', async () => {
    const res = await authorize();

    const location = expectLoginRedirect(res);
    const returnTo = new URL(location.searchParams.get('return_to')!);
    expect(`${returnTo.origin}${returnTo.pathname}`).toBe(
      `${env.OIDC_ISSUER}/authorize`,
    );
    expect(returnTo.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(returnTo.searchParams.get('state')).toBe('state-xyz');
    expect(returnTo.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
  });

  it('2. 쿠키 없음 + prompt=none → 로그인 화면 대신 RP 로 error=login_required', async () => {
    const res = await authorize(undefined, { prompt: 'none' });

    expect(res.status).toBe(302);
    const location = new URL(res.headers.location);
    expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('login_required');
    expect(location.searchParams.get('state')).toBe('state-xyz');
  });

  it('3. 유효한 세션 → code 발급, id_token 의 auth_time = 세션의 로그인 시각', async () => {
    const { cookie } = await createLoggedInUser(app);
    const { codeChallenge, codeVerifier } = createPkce();

    const res = await authorize(cookie, { code_challenge: codeChallenge });

    expect(res.status).toBe(302);
    const code = new URL(res.headers.location).searchParams.get('code')!;
    expect(code).toBeTruthy();

    const tokenRes = await postToken(app, code, codeVerifier, REDIRECT_URI);
    const claims = jose.decodeJwt(tokenRes.body.id_token);
    const row = await getSession(cookie);
    expect(claims.auth_time).toBe(Math.floor(row.authTime.getTime() / 1000));
  });

  it('4. 엉터리 쿠키 → 로그인 화면', async () => {
    expectLoginRedirect(await authorize('idp_session=not-a-real-token'));
  });

  it('5. 폐기된 세션(로그아웃·밴) → 로그인 화면', async () => {
    const { cookie } = await createLoggedInUser(app);
    await db
      .update(session)
      .set({ revokedAt: new Date() })
      .where(sessionWhere(cookie));

    expectLoginRedirect(await authorize(cookie));
  });

  it('6. 7일 미사용으로 만료(expires_at 지남) → 로그인 화면', async () => {
    const { cookie } = await createLoggedInUser(app);
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(sessionWhere(cookie));

    expectLoginRedirect(await authorize(cookie));
  });

  it('7. 로그인 후 30일 지남 → expires_at 이 남아 있어도 로그인 화면 (절대 상한)', async () => {
    const { cookie } = await createLoggedInUser(app);
    await db
      .update(session)
      .set({
        authTime: new Date(Date.now() - 31 * DAY),
        expiresAt: new Date(Date.now() + 3 * DAY),
      })
      .where(sessionWhere(cookie));

    expectLoginRedirect(await authorize(cookie));
  });

  it('8. 밴된 사용자 → 세션이 살아 있어도 로그인 화면', async () => {
    const { cookie, userId } = await createLoggedInUser(app);
    await db
      .update(user)
      .set({ bannedAt: new Date() })
      .where(eq(user.id, userId));

    expectLoginRedirect(await authorize(cookie));
  });

  it('9. 마지막 연장 후 하루 넘음 → expires_at 을 지금+7일로 연장 (sliding)', async () => {
    const { cookie } = await createLoggedInUser(app);
    // 이틀 전에 연장된 세션 = 만료까지 5일 남음
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() + 5 * DAY) })
      .where(sessionWhere(cookie));

    const before = Date.now();
    expect((await authorize(cookie)).status).toBe(302);

    const row = await getSession(cookie);
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 7 * DAY);
  });

  it('10. 마지막 연장 후 하루 안 됨 → 연장 UPDATE 안 함', async () => {
    const { cookie } = await createLoggedInUser(app);
    // 12시간 전에 연장된 세션 = 만료까지 6.5일 남음
    const expiresAt = new Date(Date.now() + 6.5 * DAY);
    await db.update(session).set({ expiresAt }).where(sessionWhere(cookie));

    const before = await getSession(cookie);

    expect((await authorize(cookie)).status).toBe(302);

    const row = await getSession(cookie);
    expect(row.expiresAt.getTime()).toBe(expiresAt.getTime());
    // UPDATE 가 있었으면 updated_at 이 바뀐다 ($onUpdate)
    expect(row.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('11. 연장해도 로그인 후 30일을 넘지 않음', async () => {
    const { cookie } = await createLoggedInUser(app);
    // 로그인 25일 전, 만료까지 3일(4일 전에 연장됨) → 연장하면 7일이 아니라 30일 상한(5일 뒤)까지만
    const authTime = new Date(Date.now() - 25 * DAY);
    await db
      .update(session)
      .set({ authTime, expiresAt: new Date(Date.now() + 3 * DAY) })
      .where(sessionWhere(cookie));

    expect((await authorize(cookie)).status).toBe(302);

    const row = await getSession(cookie);
    expect(row.expiresAt.getTime()).toBe(authTime.getTime() + 30 * DAY);
  });

  it('13. 30일 상한에 이미 닿은 세션 → 다시 와도 UPDATE 안 함', async () => {
    const { cookie } = await createLoggedInUser(app);
    // 로그인 28일 전, expires_at 이 이미 30일 상한(2일 뒤)
    const authTime = new Date(Date.now() - 28 * DAY);
    const capped = new Date(authTime.getTime() + 30 * DAY);
    await db
      .update(session)
      .set({ authTime, expiresAt: capped })
      .where(sessionWhere(cookie));
    const before = await getSession(cookie);

    expect((await authorize(cookie)).status).toBe(302);
    expect((await authorize(cookie)).status).toBe(302);

    const row = await getSession(cookie);
    expect(row.expiresAt.getTime()).toBe(capped.getTime());
    expect(row.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('14. 같은 이름 세션 쿠키가 둘 → 미로그인 (cookie tossing 방지)', async () => {
    const { cookie } = await createLoggedInUser(app);

    expectLoginRedirect(
      await authorize(`${cookie}; idp_session=attacker-planted`),
    );
  });

  it('15. prompt=none 에 다른 값이 같이 옴 → RP 로 error=invalid_request', async () => {
    const res = await authorize(undefined, { prompt: 'none login' });

    expect(res.status).toBe(302);
    const location = new URL(res.headers.location);
    expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('state')).toBe('state-xyz');
  });

  it('16. 로그인됨 + prompt=none + 동의 필요 → RP 로 error=consent_required', async () => {
    const { cookie } = await createLoggedInUser(app);
    const clientId = `e2e-session-${crypto.randomUUID()}`;
    await db.insert(oidcClients).values({
      clientId,
      name: 'E2E Session',
      redirectUris: [REDIRECT_URI],
      clientSecretHash: 'unused',
      skipConsent: false,
    });

    try {
      const res = await authorize(cookie, {
        client_id: clientId,
        prompt: 'none',
      });

      expect(res.status).toBe(302);
      const location = new URL(res.headers.location);
      expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI);
      expect(location.searchParams.get('error')).toBe('consent_required');
    } finally {
      await db.delete(oidcClients).where(eq(oidcClients.clientId, clientId));
    }
  });

  it('12. 로그인 쿠키 수명 = 로그인 후 30일 (미사용 7일은 DB 가 판단)', async () => {
    const { setCookie } = await createLoggedInUser(app);

    const expires = Date.parse(/Expires=([^;]+)/i.exec(setCookie)![1]);
    const days = (expires - Date.now()) / DAY;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });
});
