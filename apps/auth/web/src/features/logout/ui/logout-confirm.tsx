'use client';

import { ErrorAlert } from '@/shared/ui/error-alert';
import { SubmitButton } from '@/shared/ui/submit-button';
import { useLogout } from '../model/use-logout';

// "로그아웃할까요?" 확인 (end_session 에 id_token_hint 가 없을 때도 서버가 여기로 보낸다)
export function LogoutConfirm() {
  const { pending, error, logout, cancel } = useLogout();

  return (
    <div className="w-full max-w-md pt-10">
      <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
        로그아웃할까요?
      </h1>
      <p className="mt-2 text-base break-keep text-white/70">
        이 브라우저에서 NOOKBOX 계정 로그인이 끝납니다.
      </p>

      <ErrorAlert message={error} />

      <div className="mt-8 space-y-3">
        <SubmitButton
          type="button"
          loading={pending}
          spinnerOnly
          onClick={logout}
        >
          로그아웃
        </SubmitButton>
        <SubmitButton
          type="button"
          variant="ghost"
          className="bg-neutral-700/60 text-base hover:bg-neutral-700/70!"
          loading={false}
          disabled={pending}
          onClick={cancel}
        >
          취소
        </SubmitButton>
      </div>
    </div>
  );
}
