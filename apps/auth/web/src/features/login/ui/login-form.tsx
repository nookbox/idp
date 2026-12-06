'use client';

import { withReturnTo } from '@/shared/lib/return-to';
import { ErrorAlert } from '@/shared/ui/error-alert';
import { FloatingLabelInput } from '@/shared/ui/floating-label-input';
import { SubmitButton } from '@/shared/ui/submit-button';
import Link from 'next/link';
import { useLoginForm } from '../model/use-login-form';

export function LoginForm({ returnTo }: { returnTo?: string }) {
  const { register, errors, isSubmitting, serverError, onSubmit } =
    useLoginForm(returnTo);

  return (
    <div className="w-full max-w-md pt-10">
      <div className="pb-2">
        <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
          로그인 정보를 입력하세요
        </h1>
        <h2 className="text-lg/10 font-semibold text-white/70">
          아니면 새 계정으로 시작하세요
        </h2>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <FloatingLabelInput
            labelName="이메일"
            id="email"
            type="email"
            autoComplete="email"
            {...register('email')}
          />
          {errors.email && (
            <p className="text-xs text-destructive">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <FloatingLabelInput
            labelName="비밀번호"
            id="password"
            type="password"
            autoComplete="current-password"
            {...register('password')}
          />
          {errors.password && (
            <p className="text-xs text-destructive">
              {errors.password.message}
            </p>
          )}
        </div>

        <ErrorAlert message={serverError} />

        <SubmitButton loading={isSubmitting} loadingText="로그인 중">
          로그인
        </SubmitButton>
      </form>

      <div className="text-muted-foreground mt-4 flex justify-center gap-2 text-sm">
        계정이 없으신가요?
        <Link
          href={withReturnTo('/signup', returnTo)}
          className="hover:text-foreground underline"
        >
          가입하기
        </Link>
      </div>
    </div>
  );
}
