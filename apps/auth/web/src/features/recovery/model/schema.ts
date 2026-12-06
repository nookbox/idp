import { codeSchema, nameSchema, passwordSchema } from '@/entities/user';
import { z } from 'zod';

export const recoverySchema = z.object({
  code: codeSchema,
  password: passwordSchema,
  name: nameSchema,
});

export type RecoveryFormValues = z.infer<typeof recoverySchema>;
