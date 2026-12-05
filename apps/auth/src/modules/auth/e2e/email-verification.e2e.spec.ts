import 'dotenv/config';

import { DATABASE, type Database } from '@/database/database.types';
import {
  emailVerification,
  oidcAuthorizationCodes,
  oidcRefreshTokens,
  session,
  user,
} from '@/database/schema';
import type { INestApplication } from '@nestjs/common';
import * as crypto from 'crypto';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import {
  CLIENT_ID,
  createTestApp,
  fakeMailer,
  type FakeOtpMailer,
  randomIp,
  WEB_URL,
} from '../../oidc/e2e/helpers';

const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a brand new password';
const ORIGIN = new URL(WEB_URL).origin;
const INVALID_CODE = '인증 코드가 올바르지 않거나 만료되었습니다';

describe('이메일 인증 OTP (e2e)', () => {
  let app: INestApplication;
  let db: Database;
  let mailer: FakeOtpMailer;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get<Database>(DATABASE);
    mailer = fakeMailer(app);
  });

  afterAll(async () => {
    // user 를 지우면 session·email_verification·refresh token 은 cascade (code 는 아니라 먼저)
    if (createdEmails.length) {
      const ids = db
        .select({ id: user.id })
        .from(user)
        .where(inArray(user.email, createdEmails));
      await db
        .delete(oidcAuthorizationCodes)
        .where(inArray(oidcAuthorizationCodes.userId, ids));
      await db.delete(user).where(inArray(user.email, createdEmails));
    }
    await app.close();
  });

  function newEmail() {
    const email = `e2e-${crypto.randomUUID()}@test.local`;
    createdEmails.push(email);
    return email;
  }

  function post(path: string, body: object, cookie?: string, ip = randomIp()) {
    const req = request(app.getHttpServer())
      .post(`/api/auth${path}`)
      .set('Origin', ORIGIN)
      .set('cf-connecting-ip', ip);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body);
  }

  function sessionCookie(res: request.Response): string | undefined {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    return raw?.find((c) => c.startsWith('idp_session='))?.split(';')[0];
  }

  async function userOf(email: string) {
    const [row] = await db.select().from(user).where(eq(user.email, email));
    return row;
  }

  async function codeRowOf(email: string) {
    const [row] = await db
      .select()
      .from(emailVerification)
      .where(eq(emailVerification.userId, (await userOf(email)).id));
    return row;
  }

  // 가입 → 세션 쿠키·이메일 돌려줌 (메일은 성공)
  async function signupUser(name = '테스트') {
    const email = newEmail();
    const res = await post('/signup', { email, password: PASSWORD, name });
    expect(res.status).toBe(201);
    return { email, cookie: sessionCookie(res)! };
  }

  // 쿨다운이 지난 것처럼
  async function skipCooldown(email: string) {
    await db
      .update(emailVerification)
      .set({ lastSentAt: new Date(Date.now() - 61_000) })
      .where(eq(emailVerification.userId, (await userOf(email)).id));
  }

  // 틀린 코드 (진짜 코드와 다른 6자리)
  function wrongCodeOf(code: string) {
    return code === '000000' ? '111111' : '000000';
  }

  it('1. 가입 → 201 {created, emailSent:true} + 세션 쿠키, 미인증, 코드 메일 1통 (DB 엔 해시만, 10분)', async () => {
    const email = newEmail();

    const res = await post('/signup', { email, password: PASSWORD, name: 'a' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'created', emailSent: true });
    expect(sessionCookie(res)).toBeDefined();
    expect((await userOf(email)).emailVerified).toBe(false);

    const code = mailer.lastCode(email)!;
    expect(code).toMatch(/^\d{6}$/);
    const row = await codeRowOf(email);
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toBe(
      crypto.createHash('sha256').update(code).digest('hex'),
    );
    expect(row.purpose).toBe('verify');
    const minutes = (row.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);
  });

  it('2. 가입 때 발송 실패 → 가입은 성공(emailSent:false, 세션 있음), 실패는 쿨다운·하루 횟수에 안 셈', async () => {
    const email = newEmail();
    mailer.failNext = 1;

    const res = await post('/signup', { email, password: PASSWORD, name: 'a' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'created', emailSent: false });
    const cookie = sessionCookie(res)!;
    expect(cookie).toBeDefined();
    expect(await codeRowOf(email)).toMatchObject({
      lastSentAt: null,
      sendCount: 0,
    });

    // 쿨다운 없이 바로 재전송 가능
    const resend = await post('/email-verification/send', {}, cookie);
    expect(resend.status).toBe(200);
    expect(resend.body).toEqual({ emailSent: true });
    expect((await codeRowOf(email)).sendCount).toBe(1);
  });

  it('3. 코드 확인 성공 → 204, email_verified=true, 같은 코드 재사용 → 400', async () => {
    const { email, cookie } = await signupUser();
    const code = mailer.lastCode(email)!;

    const ok = await post('/email-verification/confirm', { code }, cookie);
    expect(ok.status).toBe(204);
    expect((await userOf(email)).emailVerified).toBe(true);

    const again = await post('/email-verification/confirm', { code }, cookie);
    expect(again.status).toBe(409); // 이미 인증됨
  });

  it('4. 5번 틀리면 그 코드 폐기 — 6번째에 맞는 코드도 400 (응답 메시지는 하나)', async () => {
    const { email, cookie } = await signupUser();
    const code = mailer.lastCode(email)!;

    for (let i = 0; i < 5; i++) {
      const res = await post(
        '/email-verification/confirm',
        { code: wrongCodeOf(code) },
        cookie,
      );
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(INVALID_CODE);
    }

    const right = await post('/email-verification/confirm', { code }, cookie);
    expect(right.status).toBe(400);
    expect(right.body.error.message).toBe(INVALID_CODE);
    expect((await userOf(email)).emailVerified).toBe(false);
  });

  it('5. 만료된 코드 → 400', async () => {
    const { email, cookie } = await signupUser();
    const code = mailer.lastCode(email)!;
    await db
      .update(emailVerification)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(emailVerification.userId, (await userOf(email)).id));

    const res = await post('/email-verification/confirm', { code }, cookie);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(INVALID_CODE);
  });

  it('6. 재전송 60초 쿨다운 → 429. 지나면 새 코드, 옛 코드는 무효', async () => {
    const { email, cookie } = await signupUser();
    const oldCode = mailer.lastCode(email)!;

    const tooSoon = await post('/email-verification/send', {}, cookie);
    expect(tooSoon.status).toBe(429);
    expect(mailer.countFor(email)).toBe(1);

    await skipCooldown(email);
    const resend = await post('/email-verification/send', {}, cookie);
    expect(resend.status).toBe(200);
    expect(mailer.countFor(email)).toBe(2);
    const newCode = mailer.lastCode(email)!;

    if (newCode !== oldCode) {
      const old = await post(
        '/email-verification/confirm',
        { code: oldCode },
        cookie,
      );
      expect(old.status).toBe(400);
    }
    const ok = await post(
      '/email-verification/confirm',
      { code: newCode },
      cookie,
    );
    expect(ok.status).toBe(204);
  });

  it('7. 이메일당 하루 5통 → 6번째 429, 24시간 지나면 다시 가능', async () => {
    const { email, cookie } = await signupUser();
    const userId = (await userOf(email)).id;
    await db
      .update(emailVerification)
      .set({ sendCount: 5, lastSentAt: new Date(Date.now() - 61_000) })
      .where(eq(emailVerification.userId, userId));

    const limited = await post('/email-verification/send', {}, cookie);
    expect(limited.status).toBe(429);

    await db
      .update(emailVerification)
      .set({ sendWindowStartedAt: new Date(Date.now() - 24 * 3600e3 - 1000) })
      .where(eq(emailVerification.userId, userId));
    const ok = await post('/email-verification/send', {}, cookie);
    expect(ok.status).toBe(200);
    expect((await codeRowOf(email)).sendCount).toBe(1);
  });

  it('8. 세션 없음 → 401, Origin 다름 → 403, 이미 인증됨 → 409', async () => {
    const noSession = [
      await post('/email-verification/send', {}),
      await post('/email-verification/confirm', { code: '123456' }),
    ];
    for (const res of noSession) expect(res.status).toBe(401);

    const { email, cookie } = await signupUser();
    const evil = await request(app.getHttpServer())
      .post('/api/auth/email-verification/send')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie)
      .send({});
    expect(evil.status).toBe(403);

    await db
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.email, email));
    await skipCooldown(email);
    const verified = await post('/email-verification/send', {}, cookie);
    expect(verified.status).toBe(409);
  });

  it('9. 발송 API(가입·재전송 합쳐서)는 IP 별 분당 5회 → 6번째 429', async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    let cookie = '';
    for (let i = 0; i < 4; i++) {
      const email = newEmail();
      const res = await post(
        '/signup',
        { email, password: PASSWORD, name: 'a' },
        undefined,
        ip,
      );
      statuses.push(res.status);
      cookie = sessionCookie(res)!;
      await skipCooldown(email);
    }
    // 5·6번째는 재전송 (가입과 같은 한도)
    for (let i = 0; i < 2; i++) {
      const res = await post('/email-verification/send', {}, cookie, ip);
      statuses.push(res.status);
    }

    expect(statuses).toEqual([201, 201, 201, 201, 200, 429]);
  });

  it('10. 되찾기: 미인증 계정 이메일로 가입 → 코드만 발송(세션·변경 없음). 선점자의 세션 확인 API 로는 그 코드 못 씀', async () => {
    const { email, cookie: squatterCookie } = await signupUser('선점자');
    const before = await userOf(email);
    await skipCooldown(email);

    const res = await post('/signup', {
      email,
      password: NEW_PASSWORD,
      name: '진짜 주인',
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'recovery', emailSent: true });
    expect(sessionCookie(res)).toBeUndefined();
    const after = await userOf(email);
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(after.name).toBe('선점자');
    expect((await codeRowOf(email)).purpose).toBe('recover');

    // 선점자가 세션 확인 API 로 되찾기 코드를 시도해도 안 됨 (purpose 다름)
    const code = mailer.lastCode(email)!;
    const squatter = await post(
      '/email-verification/confirm',
      { code },
      squatterCookie,
    );
    expect(squatter.status).toBe(400);
    expect((await codeRowOf(email)).attempts).toBe(0);
  });

  it('11. 되찾기 확인 → 204 + 새 세션, 같은 sub, 비밀번호·이름 교체, 인증됨, 기존 세션·refresh token 전부 폐기', async () => {
    const { email, cookie: squatterCookie } = await signupUser('선점자');
    const before = await userOf(email);
    await db.insert(oidcRefreshTokens).values({
      tokenHash: crypto.randomUUID(),
      familyId: crypto.randomUUID(),
      clientId: CLIENT_ID,
      userId: before.id,
      scope: 'openid offline_access',
      expiresAt: new Date(Date.now() + 3600e3),
    });
    // 선점자가 아직 교환 안 한 authorization code
    const pendingCode = crypto.randomUUID();
    await db.insert(oidcAuthorizationCodes).values({
      codeHash: pendingCode,
      clientId: CLIENT_ID,
      userId: before.id,
      redirectUri: 'http://localhost:4000/callback',
      scope: 'openid',
      codeChallenge: 'x',
      authTime: new Date(),
      expiresAt: new Date(Date.now() + 300e3),
    });
    await skipCooldown(email);
    await post('/signup', { email, password: NEW_PASSWORD, name: '진짜 주인' });
    const code = mailer.lastCode(email)!;

    const res = await post('/recovery/confirm', {
      email,
      code,
      password: NEW_PASSWORD,
      name: '진짜 주인',
    });

    expect(res.status).toBe(204);
    const newCookie = sessionCookie(res);
    expect(newCookie).toBeDefined();

    const after = await userOf(email);
    expect(after.id).toBe(before.id); // 같은 sub
    expect(after.name).toBe('진짜 주인');
    expect(after.emailVerified).toBe(true);

    // 선점자 세션은 폐기, 새 세션만 살아 있음
    const sessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, before.id));
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.revokedAt === null)).toHaveLength(1);
    const squatter = await post('/email-verification/send', {}, squatterCookie);
    expect(squatter.status).toBe(401);

    const tokens = await db
      .select()
      .from(oidcRefreshTokens)
      .where(eq(oidcRefreshTokens.userId, before.id));
    expect(tokens.every((t) => t.revoked)).toBe(true);
    const codes = await db
      .select()
      .from(oidcAuthorizationCodes)
      .where(eq(oidcAuthorizationCodes.codeHash, pendingCode));
    expect(codes).toHaveLength(0);

    // 새 비밀번호로만 로그인
    const login = (password: string) =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .send({ email, password });
    expect((await login(NEW_PASSWORD)).status).toBe(204);
    expect((await login(PASSWORD)).status).toBe(401);
  });

  it('12. 되찾기: 비밀번호 없는 예전 계정(인증됨)도 가능', async () => {
    const email = newEmail();
    const id = crypto.randomUUID();
    await db
      .insert(user)
      .values({ id, name: 'legacy', email, emailVerified: true });

    const res = await post('/signup', { email, password: PASSWORD, name: 'n' });
    expect(res.body).toEqual({ status: 'recovery', emailSent: true });

    const confirm = await post('/recovery/confirm', {
      email,
      code: mailer.lastCode(email)!,
      password: PASSWORD,
      name: 'n',
    });
    expect(confirm.status).toBe(204);
    expect((await userOf(email)).passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('13. 되찾기 확인 실패: 틀린 코드 / 인증·비밀번호 있는 계정 / 없는 이메일 → 같은 400, 아무것도 안 바뀜', async () => {
    const { email } = await signupUser();
    await skipCooldown(email);
    await post('/signup', { email, password: NEW_PASSWORD, name: 'x' });
    const code = mailer.lastCode(email)!;

    const wrong = await post('/recovery/confirm', {
      email,
      code: wrongCodeOf(code),
      password: NEW_PASSWORD,
      name: 'x',
    });

    const verified = await signupUser();
    await db
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.email, verified.email));
    const notEligible = await post('/recovery/confirm', {
      email: verified.email,
      code: '123456',
      password: NEW_PASSWORD,
      name: 'x',
    });

    const nobody = await post('/recovery/confirm', {
      email: `nobody-${crypto.randomUUID()}@test.local`,
      code: '123456',
      password: NEW_PASSWORD,
      name: 'x',
    });

    for (const res of [wrong, notEligible, nobody]) {
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(INVALID_CODE);
      expect(sessionCookie(res)).toBeUndefined();
    }
    expect((await userOf(email)).name).toBe('테스트');
  });

  it('14. 되찾기 코드는 세션 확인용 코드와 섞이지 않음: 되찾기 확인 API 에 verify 코드 → 400', async () => {
    const { email } = await signupUser();
    const verifyCode = mailer.lastCode(email)!;

    const res = await post('/recovery/confirm', {
      email,
      code: verifyCode,
      password: NEW_PASSWORD,
      name: 'x',
    });

    expect(res.status).toBe(400);
    expect((await userOf(email)).name).toBe('테스트');
  });

  it('15. 되찾기 가입 재요청은 쿨다운을 따른다 → 60초 안이면 429', async () => {
    const { email } = await signupUser();

    const res = await post('/signup', { email, password: PASSWORD, name: 'a' });

    expect(res.status).toBe(429);
  });

  it('16. 늦게 실패한 발송은 그 사이 성공한 발송의 쿨다운·횟수를 지우지 않는다', async () => {
    const { email, cookie } = await signupUser();
    await skipCooldown(email);

    // A: 메일 서버가 늦게 실패로 답한다
    let finishA!: (r: { ok: false; error: string }) => void;
    mailer.hold = new Promise((resolve) => (finishA = resolve));
    const a = post('/email-verification/send', {}, cookie).then((r) => r); // supertest 는 then 해야 보낸다
    await waitFor(async () => (await codeRowOf(email)).sendCount === 2);

    // A 가 매달린 사이 쿨다운이 지나 B 가 성공
    await skipCooldown(email);
    const b = await post('/email-verification/send', {}, cookie);
    expect(b.body).toEqual({ emailSent: true });

    finishA({ ok: false, error: 'late_failure' });
    expect((await a).body).toEqual({ emailSent: false });

    const row = await codeRowOf(email);
    expect(row.sendCount).toBe(2); // 가입 1 + B 1 (실패한 A 는 안 셈)
    expect(row.lastSentAt).not.toBeNull(); // B 의 쿨다운 유지
  });

  it('17. 로그인 도중 되찾기로 비밀번호가 바뀌면 그 로그인은 세션을 못 만든다', async () => {
    const { email } = await signupUser();
    const userId = (await userOf(email)).id;
    await db.delete(session).where(eq(session.userId, userId));

    // 되찾기 트랜잭션 흉내: user 행을 바꾼 채 잠금을 쥐고 있는다
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let updated!: () => void;
    const didUpdate = new Promise<void>((r) => (updated = r));
    const recovery = db.transaction(async (tx) => {
      await tx
        .update(user)
        .set({ passwordHash: 'replaced-by-recovery' })
        .where(eq(user.id, userId));
      updated();
      await held;
    });
    await didUpdate;

    // 로그인은 아직 커밋 안 된 옛 비밀번호로 확인을 통과하고 세션 INSERT 앞에서 기다린다
    const loginRes = request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .send({ email, password: PASSWORD })
      .then((r) => r);
    await new Promise((r) => setTimeout(r, 500));
    release();
    await recovery;

    expect((await loginRes).status).toBe(401);
    const sessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, userId));
    expect(sessions).toHaveLength(0);
  });

  async function waitFor(check: () => Promise<boolean>) {
    for (let i = 0; i < 50; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('waitFor timeout');
  }
});
