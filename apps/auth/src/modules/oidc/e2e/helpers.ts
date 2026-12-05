import 'dotenv/config';

import { AppModule } from '@/app.module';
import type { MailResult } from '@/lib/mailer';
import { OtpMailer, type SendOtpParams } from '@/modules/auth/mailers/otp.mailer';
import { DATABASE, type Database } from '@/database/database.types';
import { oidcAuthorizationCodes, user } from '@/database/schema';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import * as crypto from 'crypto';
import { inArray } from 'drizzle-orm';
import request, { type Response } from 'supertest';

// OIDC e2e 공통 도우미. 각 *.e2e.spec.ts 가 import 해서 쓴다.
// 테스트가 RP·브라우저 역할을 한다 (code 는 IdP 가 만들고, 테스트는 Location 에서 꺼내기만)

export const CLIENT_ID = process.env.CLIENT_ID!;
export const CLIENT_SECRET = process.env.CLIENT_SECRET!;
export const REDIRECT_URI = 'http://localhost:4000/callback';

const TEST_PASSWORD = 'e2e-test-password';

// 이 테스트 파일에서 만든 사용자 (closeTestApp 에서 지움)
const createdUserIds: string[] = [];
// 앱마다 기본으로 로그인해 둔 사용자의 쿠키 (getCode 등이 씀)
const defaultCookies = new WeakMap<INestApplication, string>();

// 메일 대신 쓰는 가짜. 보낸 코드를 기억해서 테스트가 꺼내 쓴다 (진짜 메일은 안 나감)
// failNext = 다음 n 번 발송을 실패로
export class FakeOtpMailer {
  sent: { email: string; otp: string }[] = [];
  failNext = 0;

  // 다음 발송 하나를 이 Promise 가 끝날 때까지 붙잡고, 그 결과를 돌려준다 (늦게 끝나는 발송 흉내)
  hold?: Promise<MailResult>;

  async send(params: SendOtpParams): Promise<MailResult> {
    if (this.hold) {
      const held = this.hold;
      this.hold = undefined;
      const result = await held;
      if (result.ok) this.sent.push({ email: params.email, otp: params.otp });
      return result;
    }
    if (this.failNext > 0) {
      this.failNext--;
      return { ok: false, error: 'test_failure' };
    }
    this.sent.push({ email: params.email, otp: params.otp });
    return { ok: true };
  }

  // 그 이메일로 마지막에 보낸 코드
  lastCode(email: string): string | undefined {
    return this.sent.filter((m) => m.email === email).at(-1)?.otp;
  }

  countFor(email: string): number {
    return this.sent.filter((m) => m.email === email).length;
  }
}

export function fakeMailer(app: INestApplication): FakeOtpMailer {
  return app.get(OtpMailer) as unknown as FakeOtpMailer;
}

// 발송 API 는 IP 별 분당 5회라 요청마다 다른 IP 로 (cf-connecting-ip 를 믿는다)
export function randomIp() {
  return `10.${crypto.randomInt(256)}.${crypto.randomInt(256)}.${crypto.randomInt(256)}`;
}

// 진짜 서버를 띄운다 (main.ts 와 같게 /api prefix). 파일마다 beforeAll 에서 한 번.
// 테스트 사용자 하나를 만들어 로그인해 둔다 → loginCookie(app) 로 꺼내 씀
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(OtpMailer)
    .useValue(new FakeOtpMailer())
    .compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  // main.ts 와 같은 전역 ValidationPipe (DTO 검사가 테스트에서도 돌게)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
    }),
  );
  await app.init();

  const { cookie } = await createLoggedInUser(app);
  defaultCookies.set(app, cookie);
  return app;
}

// 테스트 사용자를 정리하고 앱을 닫는다. afterAll 에서 app.close() 대신
export async function closeTestApp(app: INestApplication) {
  if (createdUserIds.length > 0) {
    const db = app.get<Database>(DATABASE);
    // code 는 user 를 cascade 없이 참조해서 먼저 지운다 (session·refresh token·동의는 cascade)
    await db
      .delete(oidcAuthorizationCodes)
      .where(inArray(oidcAuthorizationCodes.userId, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  await app.close();
}

// createTestApp 이 로그인해 둔 사용자의 쿠키 ('idp_session=...')
export function loginCookie(app: INestApplication): string {
  return defaultCookies.get(app)!;
}

// 새 사용자를 만들고 진짜 POST /api/auth/login 으로 로그인한다
export async function createLoggedInUser(app: INestApplication) {
  const db = app.get<Database>(DATABASE);
  const userId = crypto.randomUUID();
  await db.insert(user).values({
    id: userId,
    name: 'E2E User',
    email: `e2e-${userId}@test.local`,
    passwordHash: await argon2.hash(TEST_PASSWORD),
  });
  createdUserIds.push(userId);

  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .set('Origin', new URL(process.env.WEB_URL!).origin)
    .send({ email: `e2e-${userId}@test.local`, password: TEST_PASSWORD });
  expect(res.status).toBe(204);

  const raw = res.headers['set-cookie'] as unknown as string[];
  const setCookie = raw.find((c) => c.startsWith('idp_session='))!;
  return { userId, cookie: setCookie.split(';')[0], setCookie };
}

export function createPkce() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');

  return { codeVerifier, codeChallenge };
}

// /authorize 를 불러서 302 Location 에서 code 꺼내기
export async function getCode(
  app: INestApplication,
  codeChallenge: string,
  scope = 'openid email profile',
) {
  // ① 보내기: 서버에 /authorize 요청 (컨트롤러의 @Query 가 이걸 받음)
  const res = await request(app.getHttpServer())
    .get('/api/oidc/authorize')
    .set('Cookie', loginCookie(app)) // 로그인한 브라우저
    .query({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

  // ② 받은 응답 확인: 302 여야 함
  expect(res.status).toBe(302);

  // ③ 꺼내기: Location 주소에서 code 만
  //    "http://localhost:4000/callback?code=abc" → "abc"
  return new URL(res.headers.location).searchParams.get('code')!;
}

export async function postToken(
  app: INestApplication,
  code: string,
  codeVerifier: string,
  redirectUri: string,
  clientSecret = CLIENT_SECRET,
): Promise<Response> {
  return request(app.getHttpServer())
    .post('/api/oidc/token')
    .auth(CLIENT_ID, clientSecret) // Authorization: Basic ... 헤더를 만들어 줌
    .type('form') // form-urlencoded 로 보냄 (JSON 아님)
    .send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });
}

export const WEB_URL = process.env.WEB_URL!;
