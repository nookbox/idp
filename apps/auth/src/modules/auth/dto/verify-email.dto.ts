import { Matches } from 'class-validator';

export class ConfirmEmailVerificationBodyDto {
  @Matches(/^\d{6}$/, { message: '인증 코드는 숫자 6자리입니다' })
  code: string;
}
