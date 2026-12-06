'use client';

import { UserAvatar, type Me } from '@/entities/user';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { LogOut } from 'lucide-react';
import { useRef } from 'react';
import { useLogout } from '../model/use-logout';

// 버튼 안 단축키 표시 (스크린리더에는 숨김)
function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      aria-hidden
      className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-white/20 bg-white/10 px-1 font-sans text-[11px] font-medium text-white/65"
    >
      {children}
    </kbd>
  );
}

// 앱 안(계정 화면)에서 누르는 로그아웃. RP 가 보낸 end_session 은 /logout 페이지가 받는다
export function LogoutDialog({ me }: { me: Pick<Me, 'name' | 'email'> }) {
  const { pending, error, logout } = useLogout();
  const logoutRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <LogOut />
          로그아웃
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        // 열리면 [로그아웃]에 포커스 → Enter 로 로그아웃, Esc 로 닫기(Radix 기본)
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          logoutRef.current?.focus();
        }}
        className="gap-0 overflow-hidden rounded-[18px] bg-[rgba(28,24,42,0.55)] p-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_24px_60px_rgba(0,0,0,0.5)] ring-white/12 backdrop-blur-xl backdrop-saturate-150 sm:max-w-[340px]"
      >
        <div className="px-[22px] pt-[22px] pb-5">
          <DialogTitle className="text-[17px] font-semibold text-white">
            이 계정에서 로그아웃할까요?
          </DialogTitle>
          <DialogDescription className="sr-only">
            이 브라우저에서 NOOKBOX 계정 로그인이 끝납니다.
          </DialogDescription>

          <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/[0.06] p-3 ring-1 ring-white/[0.08] ring-inset">
            <UserAvatar user={me} className="size-10" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {me.name}
              </p>
              <p className="truncate text-[13px] text-white/60">{me.email}</p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-sm break-keep text-red-400">
              {error}
            </p>
          )}
        </div>

        <div className="flex border-t border-white/[0.09]">
          <DialogClose
            disabled={pending}
            className="flex h-[50px] flex-1 items-center justify-center gap-2 border-r border-white/[0.09] text-sm font-medium text-white/80 transition-colors outline-none hover:bg-white/[0.04] focus-visible:bg-white/[0.06]"
          >
            로그인 유지 <Kbd>Esc</Kbd>
          </DialogClose>
          <button
            ref={logoutRef}
            type="button"
            onClick={logout}
            disabled={pending}
            className="flex h-[50px] flex-1 items-center justify-center gap-2 bg-white/[0.06] text-sm font-semibold text-white transition-colors outline-none hover:bg-white/10 focus-visible:bg-white/10"
          >
            {pending ? <Spinner /> : null}
            로그아웃 <Kbd>↵</Kbd>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
