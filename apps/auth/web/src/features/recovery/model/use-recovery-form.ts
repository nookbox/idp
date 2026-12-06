import { authApi } from '@/shared/api/auth-api';
import {
  RECOVERY_COOLDOWN_KEY,
  RESEND_COOLDOWN_SECONDS,
  VERIFY_EMAIL_COOLDOWN_KEY,
} from '@/shared/config/cooldown';
import { safeReturnTo, withReturnTo } from '@/shared/lib/return-to';
import { useCooldown } from '@/shared/lib/use-cooldown';
import { useExclusive } from '@/shared/lib/use-exclusive';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { recoverySchema, type RecoveryFormValues } from './schema';

type SignupResponse = { status: 'created' | 'recovery'; emailSent: boolean };

export function useRecoveryForm(email: string, returnTo: string | undefined) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const { remaining: cooldown, start } = useCooldown(RECOVERY_COOLDOWN_KEY);
  // 계정이 그새 사라져 재전송이 새 가입(created)이 되면 다음 화면 쿨다운도 건다
  const verifyCooldown = useCooldown(VERIFY_EMAIL_COOLDOWN_KEY);
  // [가입 마치기]·[코드 재전송] 은 한 번에 하나만 (재전송이 코드를 바꾸면 진행 중인 확인이 실패)
  const { busy, run } = useExclusive();

  const {
    register,
    handleSubmit,
    trigger,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RecoveryFormValues>({
    resolver: standardSchemaResolver(recoverySchema),
    defaultValues: { code: '', password: '', name: '' },
  });

  const confirm = (values: RecoveryFormValues) => run(() => doConfirm(values));
  // trigger() 를 기다리기 전에 잠근다 (검증 도중 [가입 마치기] 가 끼어들지 않게)
  const resend = () => run(doResend);

  async function doConfirm(values: RecoveryFormValues) {
    setServerError(null);
    const res = await authApi('/recovery/confirm', {
      body: { email, ...values },
      fallback: '가입을 마치지 못했습니다. 잠시 후 다시 시도해 주세요.',
    });
    if (!res.ok) {
      setServerError(res.message);
      return;
    }
    // 새 세션 쿠키가 발급됐다 (인증도 끝남). 이동 직전에 검사
    window.location.assign(safeReturnTo(returnTo));
  }

  // 코드 재전송 = 같은 이메일로 가입을 다시 부르기 (서버 결정).
  // 가입 API 는 비밀번호·이름을 요구하고, 이 계정이 더 이상 되찾기 대상이 아니면
  // 그 값으로 새 계정을 만든다 → 가짜 값을 넣지 않고 사용자가 입력한 값을 보낸다
  async function doResend() {
    setServerError(null);
    if (!(await trigger(['password', 'name']))) {
      setServerError('재전송하려면 새 비밀번호와 이름을 먼저 입력해 주세요.');
      return;
    }

    const { password, name } = getValues();
    const res = await authApi<SignupResponse>('/signup', {
      body: { email, password, name },
      fallback: '이메일 전송에 실패했습니다',
    });

    if (!res.ok) {
      setServerError(res.message); // 429 "잠시 후 다시 시도해 주세요", 409 등
      return;
    }
    if (res.data.status === 'created') {
      if (res.data.emailSent) verifyCooldown.start(RESEND_COOLDOWN_SECONDS);
      // 그새 계정이 사라져 새로 가입됨 (세션 발급) → 일반 인증 화면으로
      router.push(
        withReturnTo(
          '/verify-email',
          returnTo,
          res.data.emailSent ? {} : { mail: 'failed' },
        ),
      );
      return;
    }
    if (!res.data.emailSent) {
      setServerError('메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
      return;
    }
    start(RESEND_COOLDOWN_SECONDS);
    toast.success('인증 코드를 다시 보냈습니다.', {
      description: '메일이 보이지 않으면 스팸함도 확인해 주세요',
      duration: 5000,
    });
  }

  return {
    register,
    errors,
    isSubmitting,
    serverError,
    busy,
    cooldown,
    resend,
    onSubmit: handleSubmit(confirm),
  };
}
