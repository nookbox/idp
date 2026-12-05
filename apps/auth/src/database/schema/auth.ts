import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { InferSelectModel } from 'drizzle-orm';
import { timestamps } from './timestamps';

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'), // 이미지 절대 URL
  imageKey: text('image_key'),
  imageSource: text('image_source'), // 'upload' | 'google' | null
  marketingConsent: boolean('marketing_consent').default(false).notNull(),
  // argon2id 해시 문자열(파라미터 포함). 소셜 전용 가입자는 null
  passwordHash: text('password_hash'),
  // null = 정상. 값 = 밴된 시각 (밴이면 로그인·/authorize 모두 미로그인 취급)
  bannedAt: timestamp('banned_at', { withTimezone: true }),
  ...timestamps,
});

export type User = InferSelectModel<typeof user>;

// 소셜 로그인 연결 (identity brokering 대비). 한 사용자에 여러 provider 가능
export const identity = pgTable(
  'identity',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // 'google' | 'kakao' ...
    providerUserId: text('provider_user_id').notNull(), // provider 쪽 sub
    ...timestamps,
  },
  (t) => [
    unique().on(t.provider, t.providerUserId),
    index('identity_user_id_idx').on(t.userId),
  ],
);

// IdP 로그인 세션 (서버 세션). 쿠키엔 랜덤 원문, 여기엔 해시만
export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(), // 나중에 id_token 의 sid
    tokenHash: text('token_hash').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    authTime: timestamp('auth_time', { withTimezone: true }).notNull(), // 로그인한 시각 (30일 절대 상한 기준)
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(), // 7일 미사용 만료 (sliding)
    revokedAt: timestamp('revoked_at', { withTimezone: true }), // null = 유효. 로그아웃·밴 때 채움
    ...timestamps,
  },
  // 밴 때 그 사용자 세션 전부 폐기 + user 삭제 cascade 용
  (t) => [index('session_user_id_idx').on(t.userId)],
);

// 이메일 인증 코드(OTP). 사용자당 1행, 재전송하면 덮어쓴다.
// 행을 지우지 않는다: 하루 발송 횟수가 같이 들어 있어서 (소비·5회 실패는 code_hash/attempts 로 표시)
export const emailVerification = pgTable('email_verification', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  // 'verify' = 로그인한 사용자의 인증, 'recover' = 미인증·비밀번호 없는 계정 되찾기. 확인 API 와 같아야 쓸 수 있다
  purpose: text('purpose').notNull(),
  // 6자리 코드의 sha256. null = 이미 썼음(소비됨)
  codeHash: text('code_hash'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(), // 발송 후 10분
  attempts: integer('attempts').default(0).notNull(), // 확인 시도 횟수. 5 가 되면 이 코드는 못 씀
  // 마지막 발송 성공 시각 (재전송 60초 쿨다운). 발송 실패면 null 로 되돌린다
  lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  // 하루(24시간 rolling) 발송 횟수와 그 창의 시작 시각
  sendCount: integer('send_count').default(0).notNull(),
  sendWindowStartedAt: timestamp('send_window_started_at', {
    withTimezone: true,
  }).notNull(),
  ...timestamps,
});

export type Identity = InferSelectModel<typeof identity>;
export type EmailVerification = InferSelectModel<typeof emailVerification>;
export type Session = InferSelectModel<typeof session>;
