import { AccountOverview } from '@/widgets/account-overview';

// 계정 화면 (미로그인이면 위젯이 /login 으로 보낸다)
export default function Home() {
  return (
    <main className="flex flex-1 items-start justify-center px-4 pt-10">
      <AccountOverview />
    </main>
  );
}
