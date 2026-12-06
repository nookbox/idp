import Link from 'next/link';

// 로그아웃 완료 (end_session 에 돌아갈 RP 주소가 없을 때도 서버가 여기로 보낸다)
export default function LogoutDonePage() {
  return (
    <div className="w-full max-w-md pt-10">
      <h1 className="scroll-m-20 text-3xl font-extrabold tracking-tight text-balance">
        로그아웃되었습니다
      </h1>
      <p className="mt-2 text-base break-keep text-white/70">
        이 브라우저에서 NOOKBOX 계정 로그인이 끝났습니다.
      </p>
      <Link
        href="/login"
        className="mt-8 flex h-12 w-full items-center justify-center rounded bg-violet-600 text-sm font-medium text-white hover:bg-violet-700"
      >
        다시 로그인
      </Link>
    </div>
  );
}
