import { SignupForm } from '@/features/signup';
import { firstParam } from '@/shared/lib/return-to';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  return <SignupForm returnTo={firstParam(params.return_to)} />;
}
