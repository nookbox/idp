import { nameSchema, passwordSchema } from '@/entities/user';
import { z } from 'zod';

export const signupSchema = z.object({
  name: nameSchema,
  email: z.string().trim().email('올바른 이메일을 입력해주세요'),
  password: passwordSchema,
});

export type SignupFormValues = z.infer<typeof signupSchema>;
