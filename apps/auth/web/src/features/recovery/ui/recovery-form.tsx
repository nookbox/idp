'use client';

import { withReturnTo } from '@/shared/lib/return-to';
import { Button } from '@/shared/ui/button';
import { ErrorAlert } from '@/shared/ui/error-alert';
import { FloatingLabelInput } from '@/shared/ui/floating-label-input';
import { SubmitButton } from '@/shared/ui/submit-button';
import Link from 'next/link';
import { useRecoveryForm } from '../model/use-recovery-form';

export function RecoveryForm({
  email,
  returnTo,
  mailFailed,
}: {
  email: string;
  returnTo?: string;
  /** 가입 때 되찾기 코드 발송이 실패했다 (signup emailSent=false) */
  mailFailed: boolean;
}) {
  const {
    register,
    errors,
    isSubmitting,
    serverError,
    busy,
    cooldown,
    resend,
    onSubmit,
  } = useRecoveryForm(email, returnTo);

  return (
    <div className="w-full max-w-md pt-10">
      <div className="pb-4">
        <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
          가입 이어서 하기
        </h1>
        <p className="mt-2 text-base break-keep text-white/70">
          {email} 로 시작한 가입이 아직 인증되지 않았어요. 메일로 받은 코드와 새
          비밀번호·이름을 입력하면 이어서 가입할 수 있어요.
        </p>
      </div>

      {mailFailed && (
        <p className="mb-4 rounded-lg border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm break-keep text-yellow-100">
          코드 메일을 보내지 못했어요. 새 비밀번호와 이름을 입력한 뒤 [재전송]을
          눌러 다시 받아 주세요.
        </p>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <FloatingLabelInput
            labelName="인증 코드 6자리"
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            {...register('code')}
          />
          {errors.code && (
            <p className="text-xs text-destructive">{errors.code.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <FloatingLabelInput
            labelName="새 비밀번호 (8자 이상, 숫자·특수문자 포함)"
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

        <ErrorAlert message={serverError} />

        <SubmitButton
          loading={isSubmitting}
          disabled={busy}
          loadingText="확인 중"
        >
          가입 마치기
        </SubmitButton>
      </form>

      <Button
        type="button"
        variant="outline"
        className="mt-3 h-11 w-full"
        disabled={busy || cooldown > 0}
        onClick={resend}
      >
        {cooldown > 0 ? `코드 재전송 (${cooldown}초)` : '코드 재전송'}
      </Button>

      <div className="text-muted-foreground mt-4 flex justify-center gap-2 text-sm">
        이미 인증한 계정인가요?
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
