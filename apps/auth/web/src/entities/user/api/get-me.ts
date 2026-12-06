import { authApi } from '@/shared/api/auth-api';
import type { Me } from '../model/types';

export type MeResult =
  | { status: 'ok'; me: Me }
  | { status: 'anonymous' } // 401: 로그인 안 됨
  | { status: 'error'; message: string };

// 지금 로그인한 사람 (세션 쿠키 기준)
export async function getMe(): Promise<MeResult> {
  const res = await authApi<Me>('/me', {
    method: 'GET',
    fallback: '계정 정보를 불러오지 못했습니다.',
  });
  if (res.ok) return { status: 'ok', me: res.data };
  if (res.status === 401) return { status: 'anonymous' };
  return { status: 'error', message: res.message };
}
