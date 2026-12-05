import { Loader2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface LoadingScreenProps {
  message?: string;
}

export function LoadingScreen({ message = 'Verifying your session…' }: LoadingScreenProps) {
  return (
    <div className="min-h-dvh w-full bg-rw-bg text-rw-text flex flex-col items-center justify-center px-6 py-12">
      <div className="flex flex-col items-center gap-6 text-center max-w-sm">
        <BrandLogo />
        <div className="flex items-center gap-3 text-sm text-rw-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-rw-accent" aria-hidden="true" />
          <span>{message}</span>
        </div>
      </div>
    </div>
  );
}
