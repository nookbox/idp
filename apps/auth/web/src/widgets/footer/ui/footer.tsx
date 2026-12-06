import { SERVICE_URL } from '@/shared/config/service';
import { ExternalLink } from '@/shared/ui/external-link';

export function Footer() {
  return (
    <footer className="relative z-10 border-t border-white/10">
      <div className="max-w-6xl w-full mx-auto px-8 py-5 xl:px-12 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between ">
        <p className="text-sm text-white/50">
          © {new Date().getFullYear()} NOOKBOX
        </p>
        <ExternalLink
          href={SERVICE_URL}
          className="text-sm text-white/55 transition-colors hover:text-white [&>svg]:size-3.5"
        >
          NOOKBOX 둘러보기
        </ExternalLink>
      </div>
    </footer>
  );
}
