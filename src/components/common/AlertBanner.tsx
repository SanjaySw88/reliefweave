import { AlertCircle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';

type AlertVariant = 'error' | 'success' | 'warning' | 'info';

interface AlertBannerProps {
  variant: AlertVariant;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
}

const VARIANT_STYLES: Record<AlertVariant, string> = {
  error: 'bg-rw-danger-bg border-rw-danger-border text-rw-danger',
  success: 'bg-rw-success-bg border-rw-success-border text-rw-success',
  warning: 'bg-rw-warning-bg border-rw-warning-border text-rw-warning',
  info: 'bg-rw-surface-secondary border-rw-border text-rw-text',
};

const VARIANT_ICONS: Record<AlertVariant, typeof AlertCircle> = {
  error: AlertCircle,
  success: CheckCircle2,
  warning: ShieldAlert,
  info: Info,
};

export function AlertBanner({ variant, title, children, onDismiss }: AlertBannerProps) {
  const Icon = VARIANT_ICONS[variant];

  return (
    <div
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${VARIANT_STYLES[variant]}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <div className="text-sm">{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md opacity-75 hover:opacity-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
