import { VerifyEmailForm } from '@/features/verify-email';
import { firstParam } from '@/shared/lib/return-to';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  return (
    <VerifyEmailForm
      returnTo={firstParam(params.return_to)}
      mailFailed={firstParam(params.mail) === 'failed'}
    />
  );
}
