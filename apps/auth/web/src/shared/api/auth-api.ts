import { AUTH_URL } from '@/shared/config/auth';

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string };

const NETWORK_ERROR = '서버에 연결할 수 없습니다.';
const TOO_MANY = '잠시 후 다시 시도해 주세요';

// 서버 에러 응답은 { error: { statusCode, message, details } } (AllExceptionsFilter).
// ValidationPipe 400 은 message 가 "Bad Request Exception" 이고 실제 문구는 details.message(배열) 에 있다.
function pickMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const err = ((body as { error?: unknown }).error ?? body) as {
    message?: unknown;
    details?: { message?: unknown } | unknown;
  };

  const detail =
    err.details && typeof err.details === 'object'
      ? (err.details as { message?: unknown }).message
      : undefined;
  const first = Array.isArray(detail) ? detail[0] : detail;
  if (typeof first === 'string' && first) return first;

  return typeof err.message === 'string' && err.message
    ? err.message
    : undefined;
}

/**
 * auth 서버 API 호출 (/api/auth/*). 세션 쿠키 때문에 항상 credentials: 'include'.
 * 실패면 화면에 보여 줄 문구까지 만들어 돌려준다.
 */
export async function authApi<T = null>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; fallback?: string } = {},
): Promise<ApiResult<T>> {
  const {
    method = 'POST',
    body,
    fallback = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  } = options;

  let res: Response;
  try {
    res = await fetch(`${AUTH_URL}/api/auth${path}`, {
      method,
      credentials: 'include',
      headers:
        body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, message: NETWORK_ERROR };
  }

  if (res.ok) {
    // 204 는 본문이 없다
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { ok: true, status: res.status, data: data as T };
  }

  // 429 는 쿨다운·하루 상한·IP 제한(영문 ThrottlerException) 모두 같은 문구로
  if (res.status === 429) return { ok: false, status: 429, message: TOO_MANY };
  // 5xx 원문은 보여 주지 않는다
  if (res.status >= 500)
    return { ok: false, status: res.status, message: fallback };

  const message = pickMessage(await res.json().catch(() => null));
  return { ok: false, status: res.status, message: message ?? fallback };
}
