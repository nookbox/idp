import { authApi } from '@/shared/api/auth-api';
import {
  RECOVERY_COOLDOWN_KEY,
  RESEND_COOLDOWN_SECONDS,
  VERIFY_EMAIL_COOLDOWN_KEY,
} from '@/shared/config/cooldown';
import { useCooldown } from '@/shared/lib/use-cooldown';
import { withReturnTo } from '@/shared/lib/return-to';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { signupSchema, type SignupFormValues } from './schema';

type SignupResponse = { status: 'created' | 'recovery'; emailSent: boolean };

export function useSignupForm(returnTo: string | undefined) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  // 가입이 코드를 이미 보냈으니 다음 화면의 [재전송] 쿨다운을 미리 건다
  const verifyCooldown = useCooldown(VERIFY_EMAIL_COOLDOWN_KEY);
  const recoveryCooldown = useCooldown(RECOVERY_COOLDOWN_KEY);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: standardSchemaResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  async function submit(values: SignupFormValues) {
    setServerError(null);
    const res = await authApi<SignupResponse>('/signup', {
      body: values,
      fallback: '가입하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    });
    if (!res.ok) {
      setServerError(res.message); // 409 "이미 가입된 이메일입니다", 429 등
      return;
    }

    const { status, emailSent } = res.data;
    // 발송 실패면 서버가 쿨다운을 풀어 둔다 → 다음 화면에서 바로 [재전송] 가능하게 쿨다운 안 검
    const mail: Record<string, string> = emailSent ? {} : { mail: 'failed' };

    if (status === 'created') {
      // 세션 쿠키가 발급됐다 (미인증이어도 로그인 상태)
      if (emailSent) verifyCooldown.start(RESEND_COOLDOWN_SECONDS);
      router.push(withReturnTo('/verify-email', returnTo, mail));
      return;
    }

    // 미인증·비밀번호 없는 기존 계정: 세션 없이 되찾기 코드만 발송됨
    if (emailSent) recoveryCooldown.start(RESEND_COOLDOWN_SECONDS);
    router.push(
      withReturnTo('/recovery', returnTo, { email: values.email, ...mail }),
    );
  }

  return {
    register,
    errors,
    isSubmitting,
    serverError,
    onSubmit: handleSubmit(submit),
  };
}
