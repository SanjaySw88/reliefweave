import type { ReactNode } from 'react';
import { BrandLogo } from '../../components/common/BrandLogo';
import { ThemeSwitcher } from '../../components/common/ThemeSwitcher';
import { BRAND } from '../../styles/tokens';

interface AuthLayoutProps {
  children: ReactNode;
  maxWidth?: 'md' | 'lg' | 'xl';
}

const MAX_WIDTH_CLASS: Record<'md' | 'lg' | 'xl', string> = {
  md: 'max-w-lg mx-auto',
  lg: 'max-w-4xl mx-auto',
  xl: 'max-w-7xl mx-auto',
};

export function AuthLayout({ children, maxWidth = 'xl' }: AuthLayoutProps) {
  return (
    <div className="min-h-dvh w-full bg-rw-bg text-rw-text flex flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 w-full border-b border-rw-border bg-rw-surface">
        <div className="flex w-full items-center justify-between gap-3 px-4 sm:px-6 lg:px-10 h-16">
          <div className="min-w-0">
            <div className="sm:hidden">
              <BrandLogo compact />
            </div>
            <div className="hidden sm:block">
              <BrandLogo />
            </div>
          </div>
          <div className="sm:hidden shrink-0">
            <ThemeSwitcher compact />
          </div>
          <div className="hidden sm:block shrink-0">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full px-4 sm:px-6 lg:px-10 py-6 sm:py-10 lg:py-12">
        <div className={`w-full ${MAX_WIDTH_CLASS[maxWidth]}`}>{children}</div>
      </main>

      <footer className="w-full border-t border-rw-border bg-rw-surface/60">
        <div className="flex w-full flex-col sm:flex-row items-center justify-between gap-2 px-4 sm:px-6 lg:px-10 py-4 text-xs text-rw-text-secondary">
          <span>
            {BRAND.name} · {BRAND.tagline}
          </span>
          <span>Disaster Relief Coordination Platform</span>
        </div>
      </footer>
    </div>
  );
}
