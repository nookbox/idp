import { authApi } from '@/shared/api/auth-api';
import { safeReturnTo } from '@/shared/lib/return-to';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { loginSchema, type LoginFormValues } from './schema';

export function useLoginForm(returnTo: string | undefined) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: standardSchemaResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  async function submit(values: LoginFormValues) {
    setServerError(null);
    const res = await authApi('/login', {
      body: values,
      fallback: '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    });
    if (!res.ok) {
      setServerError(res.message);
      return;
    }
    // 서버 /authorize 로 가야 하니 전체 이동. 이동 직전에 검사
    window.location.assign(safeReturnTo(returnTo));
  }

  return {
    register,
    errors,
    isSubmitting,
    serverError,
    onSubmit: handleSubmit(submit),
  };
}
