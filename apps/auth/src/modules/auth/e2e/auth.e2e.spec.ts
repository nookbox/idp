import 'dotenv/config';

import { DATABASE, type Database } from '@/database/database.types';
import { session, user } from '@/database/schema';
import type { INestApplication } from '@nestjs/common';
import * as crypto from 'crypto';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp, randomIp, WEB_URL } from '../../oidc/e2e/helpers';

const LOGIN_FAILED = '이메일 또는 비밀번호가 올바르지 않습니다';
const PASSWORD = 'correct horse battery staple';

describe('회원가입 + 로그인 (e2e)', () => {
  let app: INestApplication;
  let db: Database;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    // user 를 지우면 session 은 cascade 로 같이 지워진다
    if (createdEmails.length) {
      await db.delete(user).where(inArray(user.email, createdEmails));
    }
    await app.close();
  });

  function newEmail() {
    const email = `e2e-${crypto.randomUUID()}@test.local`;
    createdEmails.push(email);
    return email;
  }

  // origin: null = Origin 헤더 없이 보냄
  function signup(body: object, origin: string | null = WEB_URL) {
    const req = request(app.getHttpServer())
      .post('/api/auth/signup')
      .set('cf-connecting-ip', randomIp());
    if (origin) req.set('Origin', new URL(origin).origin);
    return req.send(body);
  }

  function login(body: object, origin: string | null = WEB_URL) {
    const req = request(app.getHttpServer()).post('/api/auth/login');
    if (origin) req.set('Origin', new URL(origin).origin);
    return req.send(body);
  }

  // Set-Cookie 에서 idp_session 줄 하나 꺼내기
  function sessionCookie(res: request.Response): string | undefined {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    return raw?.find((c) => c.startsWith('idp_session='));
  }

  function cookieValue(setCookie: string) {
    return setCookie.split(';')[0].slice('idp_session='.length);
  }

  async function userIdOf(email: string) {
    const [row] = await db.select().from(user).where(eq(user.email, email));
    return row.id;
  }

  async function sessionsOf(email: string) {
    return db
      .select()
      .from(session)
      .where(eq(session.userId, await userIdOf(email)));
  }

  function hashOf(token: string) {
    return crypto.createHash('sha256').update(token).digest('base64url');
  }

  async function signupUser() {
    const email = newEmail();
    const res = await signup({ email, password: PASSWORD, name: '테스트' });
    expect(res.status).toBe(201);
    // 가입도 세션을 만든다(email-verification e2e). 여기선 로그인이 만든 세션만 세려고 지움
    await db.delete(session).where(eq(session.userId, await userIdOf(email)));
    return email;
  }

  it('1. 가입 성공 → 201, 비밀번호는 argon2id 해시로만 저장', async () => {
    const email = newEmail();

    const res = await signup({ email, password: PASSWORD, name: '테스트' });

    expect(res.status).toBe(201);
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.passwordHash).not.toContain(PASSWORD);
  });

  it('2. 이미 있는 인증된 이메일(대소문자만 다름) → 409', async () => {
    const email = await signupUser();
    // 미인증 계정이면 409 대신 되찾기로 간다 (email-verification e2e)
    await db
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.email, email));

    const res = await signup({
      email: email.toUpperCase(),
      password: PASSWORD,
      name: '테스트',
    });

    expect(res.status).toBe(409);
  });

  it('3. 로그인 성공 → 204 + 세션 쿠키(HttpOnly, SameSite=Lax), DB 엔 해시만', async () => {
    const email = await signupUser();

    const res = await login({ email, password: PASSWORD });

    expect(res.status).toBe(204);
    const setCookie = sessionCookie(res);
    expect(setCookie).toBeDefined();
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//i);

    const token = cookieValue(setCookie!);
    const [row] = await db
      .select()
      .from(session)
      .where(eq(session.tokenHash, hashOf(token)));
    expect(row).toBeDefined();
    expect(row.userId).toBe(await userIdOf(email)); // 로그인한 그 사용자의 세션
    expect(row.revokedAt).toBeNull();
    // 7일 미사용 만료
    const days = (row.expiresAt.getTime() - row.authTime.getTime()) / 86400e3;
    expect(days).toBeCloseTo(7, 1);
  });

  it('4. 비밀번호 틀림과 없는 이메일 → 같은 401·같은 메시지, 쿠키 없음', async () => {
    const email = await signupUser();

    const wrongPassword = await login({ email, password: 'wrong password!!' });
    const noSuchEmail = await login({
      email: `nobody-${crypto.randomUUID()}@test.local`,
      password: PASSWORD,
    });

    for (const res of [wrongPassword, noSuchEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe(LOGIN_FAILED);
      expect(sessionCookie(res)).toBeUndefined();
    }
  });

  it('5. Origin 이 web 이 아니거나 없음 → 403 (가입·로그인 둘 다)', async () => {
    const email = await signupUser();
    const evil = 'https://evil.example';

    const signupEvil = newEmail();
    const signupNoOrigin = newEmail();

    const results = [
      await login({ email, password: PASSWORD }, evil),
      await login({ email, password: PASSWORD }, null),
      await signup({ email: signupEvil, password: PASSWORD, name: 'x' }, evil),
      await signup(
        { email: signupNoOrigin, password: PASSWORD, name: 'x' },
        null,
      ),
    ];

    for (const res of results) {
      expect(res.status).toBe(403);
      expect(sessionCookie(res)).toBeUndefined();
    }
    // 거절된 요청은 아무것도 만들지 않았다
    expect(await sessionsOf(email)).toHaveLength(0);
    const created = await db
      .select()
      .from(user)
      .where(inArray(user.email, [signupEvil, signupNoOrigin]));
    expect(created).toHaveLength(0);
  });

  it('6. 밴된 사용자 → 비밀번호 맞아도 403, 세션 안 만듦', async () => {
    const email = await signupUser();
    await db
      .update(user)
      .set({ bannedAt: new Date() })
      .where(eq(user.email, email));

    const res = await login({ email, password: PASSWORD });

    expect(res.status).toBe(403);
    expect(sessionCookie(res)).toBeUndefined();
    expect(await sessionsOf(email)).toHaveLength(0);
  });

  it('7. 로그인할 때마다 새 세션 (세션 고정 방지)', async () => {
    const email = await signupUser();

    const first = cookieValue(
      sessionCookie(await login({ email, password: PASSWORD }))!,
    );
    // 이미 세션 쿠키를 들고 다시 로그인해도 그 값을 재사용하지 않는다
    const second = cookieValue(
      sessionCookie(
        await login({ email, password: PASSWORD }).set(
          'Cookie',
          `idp_session=${first}`,
        ),
      )!,
    );

    expect(second).not.toBe(first);
    const hashes = (await sessionsOf(email)).map((row) => row.tokenHash);
    expect(hashes).toHaveLength(2);
    expect(hashes).toEqual(
      expect.arrayContaining([hashOf(first), hashOf(second)]),
    );
  });

  it('8. 입력 형식 틀림(이메일 아님, 비밀번호 8자 미만, 공백뿐인 이름) → 400', async () => {
    const badEmail = await signup({
      email: 'not-an-email',
      password: PASSWORD,
      name: 'x',
    });
    const shortPassword = await signup({
      email: newEmail(),
      password: 'short',
      name: 'x',
    });

    const blankName = await signup({
      email: newEmail(),
      password: PASSWORD,
      name: '   ',
    });

    expect(badEmail.status).toBe(400);
    expect(shortPassword.status).toBe(400);
    expect(blankName.status).toBe(400);
  });

  it('9. 예전 행(비밀번호 없음, 대소문자 섞임)과 같은 이메일로 가입 → 되찾기(코드 발송만), 기존 행 그대로', async () => {
    // better-auth 시절 사용자: 비밀번호 해시는 버려졌고 이메일 대소문자가 섞였을 수 있다
    const email = newEmail();
    const legacyEmail = email.replace('e2e-', 'E2E-');
    createdEmails.push(legacyEmail);
    await db
      .insert(user)
      .values({ id: crypto.randomUUID(), name: 'legacy', email: legacyEmail });

    const res = await signup({ email, password: PASSWORD, name: '탈취 시도' });

    // 코드를 맞히기 전에는 아무것도 안 바뀌고 세션도 없다
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'recovery', emailSent: true });
    expect(sessionCookie(res)).toBeUndefined();
    const [legacy] = await db
      .select()
      .from(user)
      .where(eq(user.email, legacyEmail));
    expect(legacy.passwordHash).toBeNull();
    expect(legacy.name).toBe('legacy');
  });

  // 쿠키(idp_session=...) 로 세션 행 찾기
  async function sessionByCookie(cookie: string) {
    const [row] = await db
      .select()
      .from(session)
      .where(
        eq(session.tokenHash, hashOf(cookie.slice('idp_session='.length))),
      );
    return row;
  }

  async function loginCookieOf(email: string) {
    const res = await login({ email, password: PASSWORD });
    expect(res.status).toBe(204);
    return sessionCookie(res)!.split(';')[0];
  }

  function logout(cookie?: string, origin: string | null = WEB_URL) {
    const req = request(app.getHttpServer()).post('/api/auth/logout');
    if (origin) req.set('Origin', new URL(origin).origin);
    if (cookie) req.set('Cookie', cookie);
    return req.send();
  }

  it('10. POST /logout → 204 + 쿠키 삭제 + 세션 폐기', async () => {
    const email = await signupUser();
    const cookie = await loginCookieOf(email);

    const res = await logout(cookie);

    expect(res.status).toBe(204);
    const cleared = sessionCookie(res);
    expect(cleared).toMatch(/^idp_session=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect((await sessionByCookie(cookie)).revokedAt).not.toBeNull();

    // 폐기된 쿠키로는 /me 도 401
    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookie);
    expect(me.status).toBe(401);
  });

  it('11. POST /logout: 다른 Origin·Origin 없음 → 403, 세션 그대로', async () => {
    const email = await signupUser();
    const cookie = await loginCookieOf(email);

    for (const origin of ['https://evil.example', null]) {
      const res = await logout(cookie, origin);
      expect(res.status).toBe(403);
      expect(sessionCookie(res)).toBeUndefined();
    }
    expect((await sessionByCookie(cookie)).revokedAt).toBeNull();
  });

  it('12. POST /logout: 세션 없어도(쿠키 없음·엉터리·이미 폐기) 204', async () => {
    const email = await signupUser();
    const cookie = await loginCookieOf(email);
    expect((await logout(cookie)).status).toBe(204);

    for (const c of [undefined, 'idp_session=not-a-real-token', cookie]) {
      expect((await logout(c)).status).toBe(204);
    }
  });

  it('13. GET /me: 로그인 → { id, email, name, emailVerified }, 미로그인 → 401', async () => {
    const email = await signupUser();
    const cookie = await loginCookieOf(email);

    // GET 이라 Origin 없이도 된다
    const res = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: await userIdOf(email),
      email,
      name: '테스트',
      emailVerified: false,
    });

    const anon = await request(app.getHttpServer()).get('/api/auth/me');
    expect(anon.status).toBe(401);
  });
});
