export interface AccessTokenPayload {
  scope: string; // 'openid email profile' 처럼 공백으로 이어 붙인 문자열
  client_id: string;
}

/** /authorize 에서 authorization code 를 발급할 때 넣는 값 */
export type IssueCodeInput = {
  clientId: string;
  userId: string;
  redirectUri: string;
  scope: string;
  nonce?: string;
  codeChallenge: string;
  authTime: Date;
};

/** access token 에 필요한 값만. code 행이든 refresh token 행이든 이 모양이면 된다 */
export type AccessTokenSubject = {
  clientId: string;
  userId: string;
  scope: string;
};

/** refresh token 발급 입력. familyId 가 없으면 새 계열(code 교환), 있으면 물려받음(rotation) */
export type IssueRefreshTokenInput = {
  clientId: string;
  userId: string;
  scope: string;
  familyId?: string;
};

/**
 * end_session 판단 결과.
 * confirm = hint 없음·못 믿음 → web 확인 화면 (세션 그대로, RP 주소·state 버림)
 * logout  = hint 유효 → sub 의 세션이면 폐기하고 redirectUri(없으면 web 완료 화면)로
 */
export type EndSessionDecision =
  | { kind: 'confirm' }
  | { kind: 'logout'; userId: string; redirectUri?: string };
