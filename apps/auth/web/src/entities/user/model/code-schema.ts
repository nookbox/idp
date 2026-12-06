import { z } from 'zod';

// 이메일 인증·되찾기 코드 (서버 DTO 와 같은 규칙·문구)
export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, '인증 코드는 숫자 6자리입니다');
