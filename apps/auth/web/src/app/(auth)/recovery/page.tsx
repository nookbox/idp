import { RecoveryForm } from '@/features/recovery';
import { firstParam } from '@/shared/lib/return-to';
import Link from 'next/link';

type SearchParams = Record<string, string | string[] | undefined>;

// 가입 시 미인증·비밀번호 없는 기존 계정 → /recovery?email=...&return_to=...
export default async function RecoveryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const email = firstParam(params.email);
  const returnTo = firstParam(params.return_to);

  if (!email) {
    return (
      <div className="w-full max-w-md pt-10 text-center">
        <p className="text-muted-foreground text-sm">잘못된 접근입니다.</p>
        <Link href="/signup" className="mt-4 inline-block text-sm underline">
          가입하기로 가기
        </Link>
      </div>
    );
  }

  return (
    <RecoveryForm
      email={email}
      returnTo={returnTo}
      mailFailed={firstParam(params.mail) === 'failed'}
    />
  );
}
