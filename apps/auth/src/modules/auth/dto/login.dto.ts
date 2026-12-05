import { IsString, MaxLength } from 'class-validator';

// 형식 검사는 최소로: 틀린 형식도 "이메일 또는 비밀번호가 올바르지 않습니다" 로 같게 답한다
export class LoginBodyDto {
  @IsString()
  @MaxLength(254)
  email: string;

  @IsString()
  @MaxLength(128)
  password: string;
}
