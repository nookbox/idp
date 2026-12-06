'use client';

import { withReturnTo } from '@/shared/lib/return-to';
import { ErrorAlert } from '@/shared/ui/error-alert';
import { FloatingLabelInput } from '@/shared/ui/floating-label-input';
import { SubmitButton } from '@/shared/ui/submit-button';
import Link from 'next/link';
import { useSignupForm } from '../model/use-signup-form';

export function SignupForm({ returnTo }: { returnTo?: string }) {
  const { register, errors, isSubmitting, serverError, onSubmit } =
    useSignupForm(returnTo);

  return (
    <div className="w-full max-w-md pt-10">
      <div className="pb-2">
        <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
          새 계정 만들기
        </h1>
        <h2 className="text-lg/10 font-semibold text-white/70">
          가입하면 이메일로 인증 코드를 보내 드려요
        </h2>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <FloatingLabelInput
            labelName="이름"
            id="name"
            autoComplete="name"
            {...register('name')}
          />
          {errors.name && (
            <p className="text-xs text-destructive">{errors.name.message}</p>
          )}
        </div>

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
            labelName="비밀번호 (8자 이상, 숫자·특수문자 포함)"
            id="password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
          />
          {errors.password && (
            <p className="text-xs text-destructive">
              {errors.password.message}
            </p>
          )}
        </div>

        <ErrorAlert message={serverError} />

        <SubmitButton loading={isSubmitting} loadingText="가입 중">
          가입하기
        </SubmitButton>
      </form>

      <div className="text-muted-foreground mt-4 flex justify-center gap-2 text-sm">
        이미 계정이 있으신가요?
        <Link
          href={withReturnTo('/login', returnTo)}
          className="hover:text-foreground underline"
        >
          로그인
        </Link>
      </div>
    </div>
  );
}
