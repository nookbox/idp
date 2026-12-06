import { AUTH_URL } from '@/shared/config/auth';

// 로그인 뒤 돌아갈 수 있는 유일한 곳: 우리 서버의 /authorize (SPEC L-5)
const AUTHORIZE_PATH = '/api/oidc/authorize';

/**
 * return_to 안전 검사 (오픈 리다이렉트 방지). 이동하기 "직전에" 매번 부른다.
 * 통과 조건: 절대 URL 로 파싱됨 + origin 이 AUTH_URL 과 같음 + pathname 이 정확히 /api/oidc/authorize.
 * 아니면 '/' (계정 화면). 쿼리는 검사하지 않는다 — 서버 /authorize 가 모든 값을 다시 검증하는 관문이라.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value) return '/';

  let url: URL;
  try {
    url = new URL(value); // 상대 주소('/x', '//evil.com' 등)는 기준이 없으니 여기서 실패
  } catch {
    return '/';
  }

  if (url.origin !== new URL(AUTH_URL).origin) return '/';
  // pathname 은 파싱 때 '..'·'%2e%2e' 가 정리된 값이라 그대로 비교하면 된다
  if (url.pathname !== AUTHORIZE_PATH) return '/';

  return url.href;
}

/**
 * 다음 화면 주소에 return_to 를 "원문 그대로" 붙인다 (검사는 이동 직전에 safeReturnTo 로).
 * extra 는 email 같은 다른 쿼리.
 */
export function withReturnTo(
  path: string,
  returnTo: string | undefined,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams(extra);
  if (returnTo) params.set('return_to', returnTo);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** 서버 page 의 searchParams 값 하나를 문자열로 (배열이면 첫 번째) */
export function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
