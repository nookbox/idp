import { codeSchema, getMe } from '@/entities/user';
import { authApi } from '@/shared/api/auth-api';
import {
  RESEND_COOLDOWN_SECONDS,
  VERIFY_EMAIL_COOLDOWN_KEY,
} from '@/shared/config/cooldown';
import { safeReturnTo, withReturnTo } from '@/shared/lib/return-to';
import { useCooldown } from '@/shared/lib/use-cooldown';
import { useExclusive } from '@/shared/lib/use-exclusive';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

const schema = z.object({ code: codeSchema });
type Values = z.infer<typeof schema>;

export function useVerifyEmail(returnTo: string | undefined) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  // 확인 실패 횟수. 같은 문구가 반복돼도 칸 흔들림을 다시 재생하려고 key 로 쓴다
  const [failCount, setFailCount] = useState(0);
  // [확인]·[재전송] 은 한 번에 하나만 (재전송이 코드를 바꾸면 진행 중인 확인이 실패)
  const { busy, run } = useExclusive();
  const { remaining: cooldown, start } = useCooldown(VERIFY_EMAIL_COOLDOWN_KEY);

  const {
    control,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Values>({
    resolver: standardSchemaResolver(schema),
    defaultValues: { code: '' },
  });

  // 돌아갈 곳 (이동 직전에 검사). /authorize 로 가야 할 수 있어 전체 이동
  const leave = useCallback(
    () => window.location.assign(safeReturnTo(returnTo)),
    [returnTo],
  );
  const toLogin = useCallback(
    () => router.replace(withReturnTo('/login', returnTo)),
    [router, returnTo],
  );

  // 누구에게 보냈는지 보여 주고, 미로그인·이미 인증이면 이 화면에 있을 이유가 없다
  useEffect(() => {
    let cancelled = false;
    getMe().then((result) => {
      if (cancelled) return;
      if (result.status === 'anonymous') return toLogin();
      if (result.status === 'error') {
        setServerError(result.message);
        return void toast.error(result.message);
      }
      if (result.me.emailVerified) return leave();
      setEmail(result.me.email);
    });
    return () => {
      cancelled = true;
    };
  }, [toLogin, leave]);

  // 서버 에러는 토스트로 (칸은 빨갛게 표시만)
  function showError(message: string) {
    setServerError(message);
    toast.error(message);
  }

  const confirm = (values: Values) => run(() => doConfirm(values));
  const resend = () => run(doResend);

  async function doConfirm(values: Values) {
    setServerError(null);
    const res = await authApi('/email-verification/confirm', {
      body: { code: values.code },
      fallback: '인증하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    });
    if (res.ok || res.status === 409) return leave(); // 409 = 이미 인증됨
    if (res.status === 401) return toLogin();
    showError(res.message);
    setFailCount((n) => n + 1);
  }

  async function doResend() {
    setServerError(null);
    const res = await authApi<{ emailSent: boolean }>(
      '/email-verification/send',
      { fallback: '이메일 전송에 실패했습니다' },
    );

    if (!res.ok) {
      if (res.status === 401) return toLogin();
      if (res.status === 409) return leave(); // 이미 인증됨
      showError(res.message); // 429 "잠시 후 다시 시도해 주세요"
      return;
    }
    if (!res.data.emailSent) {
      // 발송 실패는 서버가 쿨다운을 걸지 않는다 → 바로 다시 누를 수 있게 둠
      showError('메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
      return;
    }
    start(RESEND_COOLDOWN_SECONDS);
    toast.success('인증 코드를 보냈습니다.', {
      description: '메일이 보이지 않으면 스팸함도 확인해 주세요',
      duration: 5000,
    });
  }

  return {
    email,
    control,
    isSubmitting,
    serverError,
    failCount,
    clearServerError: () => setServerError(null),
    busy,
    cooldown,
    onSubmit: handleSubmit(confirm),
    resend,
    later: leave,
  };
}
