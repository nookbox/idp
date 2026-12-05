/** 가입할 때 users 모듈에 넘기는 값 */
export type CreateUserInput = {
  name: string;
  email: string; // normalizeEmail 을 거친 값
  passwordHash: string; // argon2id 해시 (원문 비밀번호는 users 모듈로 안 넘김)
};
