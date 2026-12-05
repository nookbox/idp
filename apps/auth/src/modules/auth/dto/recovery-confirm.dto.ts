import { Matches } from 'class-validator';
import { SignupBodyDto } from './signup.dto';

// 되찾기 확인: 가입 때 입력한 값(이메일·새 비밀번호·이름) + 메일로 받은 코드
export class RecoveryConfirmBodyDto extends SignupBodyDto {
  @Matches(/^\d{6}$/, { message: '인증 코드는 숫자 6자리입니다' })
  code: string;
}
