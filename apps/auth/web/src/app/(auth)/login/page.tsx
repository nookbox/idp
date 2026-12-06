import { LoginForm } from '@/features/login';
import { firstParam } from '@/shared/lib/return-to';

type SearchParams = Record<string, string | string[] | undefined>;

// 미로그인 /authorize → /login?return_to=<우리 /authorize 주소>
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  return <LoginForm returnTo={firstParam(params.return_to)} />;
}
