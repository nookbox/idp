import { authApi } from '@/shared/api/auth-api';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

export function useLogout() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function logout() {
    setError(null);
    startTransition(async () => {
      // 세션이 없어도 204 (멱등)
      const res = await authApi('/logout', {
        fallback: '로그아웃하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      router.replace('/logout/done');
    });
  }

  return { pending, error, logout, cancel: () => router.push('/') };
}
