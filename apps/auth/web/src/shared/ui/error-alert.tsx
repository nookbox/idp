import { cn } from '@/shared/lib/utils';
import { CircleAlert } from 'lucide-react';

// 폼 에러 문구. message 가 없으면 아무것도 그리지 않는다
export function ErrorAlert({
  message,
  className,
}: {
  message: string | null | undefined;
  className?: string;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className={cn('mt-4 flex items-start gap-1.5 text-sm text-red-400', className)}
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p className="break-keep">{message}</p>
    </div>
  );
}
