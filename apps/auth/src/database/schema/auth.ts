import {
  boolean,
  index,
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

export type Identity = InferSelectModel<typeof identity>;
export type Session = InferSelectModel<typeof session>;
