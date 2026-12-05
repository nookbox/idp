import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';

export class SignupBodyDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  // NIST SP 800-63B: 최소 8자, 최대는 넉넉히(64자 이상 허용). argon2 는 길이 잘림이 없다
  @IsString()
  @Length(8, 128)
  password: string;

  @IsString()
  @Length(1, 50)
  @Matches(/\S/, { message: '이름을 입력해 주세요' }) // 공백만은 안 됨 (저장 때 trim)
  name: string;
}
