import { z } from 'zod';

// 비밀번호 규칙은 가입 때만 검사한다 (예전 규칙으로 만든 비밀번호도 로그인돼야 하니까)
export const loginSchema = z.object({
  email: z.string().trim().email('올바른 이메일을 입력해주세요'),
  password: z.string().min(1, '비밀번호를 입력해주세요'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
