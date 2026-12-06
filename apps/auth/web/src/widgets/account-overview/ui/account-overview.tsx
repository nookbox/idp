'use client';

import { getMe, UserAvatar, type Me } from '@/entities/user';
import { LogoutDialog } from '@/features/logout';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ErrorAlert } from '@/shared/ui/error-alert';
import { Spinner } from '@/shared/ui/spinner';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

// 계정 화면: 누가 로그인했는지 + 이메일 미인증이면 뱃지·[인증하기]
export function AccountOverview() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMe().then((result) => {
      if (cancelled) return;
      if (result.status === 'anonymous') return router.replace('/login');
      if (result.status === 'error') return setError(result.message);
      setMe(result.me);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (error) {
    return (
      <div className="w-full max-w-md">
        <ErrorAlert message={error} />
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex justify-center pt-10">
        <Spinner />
      </div>
    );
  }

  return (
    <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-6">
      <div className="flex items-center gap-4">
        <UserAvatar user={me} className="size-14" />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{me.name}</p>
          <div className="flex items-center gap-2">
            <p className="text-muted-foreground truncate text-sm">{me.email}</p>
            {!me.emailVerified && <Badge variant="destructive">미인증</Badge>}
          </div>
        </div>
      </div>

      {!me.emailVerified && (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-4 py-3">
          <p className="text-sm break-keep text-white/70">
            이메일 인증을 마치면 계정을 안전하게 지킬 수 있어요.
          </p>
          <Button variant="outline" size="sm" asChild>
            <Link href="/verify-email">인증하기</Link>
          </Button>
        </div>
      )}

      <div className="mt-6 flex justify-end">
        <LogoutDialog me={me} />
      </div>
    </section>
  );
}
