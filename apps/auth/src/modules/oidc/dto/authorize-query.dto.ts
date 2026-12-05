import { IsOptional, IsString } from 'class-validator';

export class AuthorizeQueryDto {
  @IsString()
  client_id: string;

  @IsString()
  redirect_uri: string;

  @IsOptional()
  @IsString()
  response_type?: string;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  code_challenge?: string;

  @IsOptional()
  @IsString()
  code_challenge_method?: string;

  @IsOptional()
  @IsString()
  nonce?: string;

  // 'none' = 화면 없이 확인만 (미로그인·미동의면 화면 대신 RP 로 에러). OIDC Core §3.1.2.1
  @IsOptional()
  @IsString()
  prompt?: string;
}
