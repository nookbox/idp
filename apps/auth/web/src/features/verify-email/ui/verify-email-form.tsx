'use client';

import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/shared/ui/input-otp';
import { Spinner } from '@/shared/ui/spinner';
import { REGEXP_ONLY_DIGITS } from 'input-otp';
import { Controller } from 'react-hook-form';
import { useVerifyEmail } from '../model/use-verify-email';

const SLOT_CLASS =
  'h-14 w-12 rounded-[10px] border font-sans bg-white/[0.04] text-[22px] font-semibold tabular-nums first:rounded-[10px] last:rounded-[10px] data-[active=true]:border-white data-[active=true]:ring-white/15 aria-invalid:border-red-400 data-[active=true]:aria-invalid:border-red-400';

export function VerifyEmailForm({
  returnTo,
  mailFailed,
}: {
  returnTo?: string;
  /** 가입 때 메일 발송이 실패했다 (signup emailSent=false) */
  mailFailed: boolean;
}) {
  const {
    email,
    control,
    isSubmitting,
    serverError,
    failCount,
    clearServerError,
    busy,
    cooldown,
    onSubmit,
    resend,
    later,
  } = useVerifyEmail(returnTo);

  return (
    <div className="w-full max-w-md pt-10">
      <div className="pb-4">
        <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
          이메일 인증
        </h1>
        <p className="mt-2 text-base break-keep text-white/70">
          {email && <span className="font-medium text-white">{email}</span>}
          {email ? ' 로 ' : ''}보낸 6자리 코드를 입력하세요.
        </p>
      </div>

      {mailFailed && (
        <p className="mb-4 rounded-lg border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm break-keep text-yellow-100">
          인증 메일을 보내지 못했어요. [재전송]을 눌러 다시 받아 주세요.
        </p>
      )}

      <div className="space-y-3">
        <Controller
          control={control}
          name="code"
          render={({ field }) => {
            const invalid = Boolean(serverError);
            return (
              <InputOTP
                // 확인이 실패할 때마다 key 가 바뀌어 흔들림이 다시 재생된다
                key={failCount}
                maxLength={6}
                pattern={REGEXP_ONLY_DIGITS}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                aria-label="인증 코드 6자리"
                disabled={busy}
                value={field.value}
                onChange={(value) => {
                  field.onChange(value);
                  clearServerError();
                }}
                onBlur={field.onBlur}
                // 6자리를 다 채우면 바로 확인
                onComplete={() => onSubmit()}
                containerClassName={
                  failCount > 0 && serverError
                    ? 'motion-safe:animate-shake'
                    : undefined
                }
              >
                <InputOTPGroup className="w-full justify-between has-aria-invalid:ring-0">
                  {Array.from({ length: 6 }, (_, i) => (
                    <InputOTPSlot
                      key={i}
                      index={i}
                      aria-invalid={invalid}
                      className={SLOT_CLASS}
                    />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            );
          }}
        />
        {/* 6자리를 다 채우면 자동으로 확인한다 (버튼 없음) */}
        <p
          aria-live="polite"
          className="flex h-5 items-center gap-2 text-sm text-white/60"
        >
          {isSubmitting && (
            <>
              <Spinner className="size-4" />
              확인 중…
            </>
          )}
        </p>
      </div>

      <div className="mt-6 flex items-center justify-between text-sm">
        <p className="text-white/60">
          코드를 받지 못했나요?{' '}
          <button
            type="button"
            className="font-medium text-white underline-offset-4 hover:underline disabled:text-white/40 disabled:no-underline"
            disabled={busy || cooldown > 0}
            onClick={resend}
          >
            {cooldown > 0 ? `재전송 (${cooldown}초)` : '재전송'}
          </button>
        </p>
        <button
          type="button"
          className="text-white/60 transition-colors hover:text-white disabled:opacity-50 "
          disabled={busy}
          onClick={later}
        >
          나중에 하기
        </button>
      </div>
    </div>
  );
}
