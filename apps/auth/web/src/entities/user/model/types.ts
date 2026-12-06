export type User = {
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  marketingConsent?: boolean;
};

/** GET /api/auth/me 응답 */
export type Me = Pick<User, 'name' | 'email' | 'emailVerified'> & {
  id: string;
};
