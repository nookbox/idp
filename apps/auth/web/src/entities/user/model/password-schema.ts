import { z } from 'zod';

// 서버 검증(apps/auth/src/modules/auth/dto/signup.dto.ts: 8~128자)보다 조금 엄격하게 (숫자·특수문자)
export const passwordSchema = z
  .string()
  .min(8, '비밀번호는 8자 이상이어야 합니다')
  .max(128, '비밀번호는 128자 이하여야 합니다')
  .regex(/\d/, '숫자를 포함해야 합니다')
  .regex(/[^a-zA-Z0-9]/, '특수문자를 포함해야 합니다');
