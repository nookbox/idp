import { IsOptional, IsString } from 'class-validator';

// GET 쿼리·POST form 둘 다 이 모양 (RP-Initiated Logout 1.0 §2)
export class EndSessionDto {
  // RP 가 받았던 id_token. 이걸로 "어느 사용자·어느 client 의 요청인지" 안다 (만료돼도 됨)
  @IsOptional()
  @IsString()
  id_token_hint?: string;

  // 로그아웃 후 돌아갈 RP 주소. hint 의 client 에 등록된 값과 정확 일치해야 함
  @IsOptional()
  @IsString()
  post_logout_redirect_uri?: string;

  // RP 가 보낸 값 그대로 post_logout_redirect_uri 에 붙여 돌려준다
  @IsOptional()
  @IsString()
  state?: string;

  // 왔으면 hint 의 aud 와 같아야 함
  @IsOptional()
  @IsString()
  client_id?: string;
}
