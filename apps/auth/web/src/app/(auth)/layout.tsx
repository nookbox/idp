import { Footer } from '@/widgets/footer';
import { Header } from '@/widgets/header';

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="absolute inset-0 flex flex-col bg-[radial-gradient(ellipse_at_50%_35%,#1B1136_0%,#0B0B14_85%)]">
      <Header />
      <main className="flex flex-1 justify-center px-4">{children}</main>
      <Footer />
    </div>
  );
}
