import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { BRAND } from '../../styles/tokens';
import { toErrorMessage } from '../../utils/errorMessage';

const FALLBACK_BOUNDARY_MESSAGE = 'An unexpected application error occurred.';

interface RootErrorBoundaryProps {
  children: ReactNode;
}

interface RootErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  public state: RootErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: unknown): RootErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: toErrorMessage(error, FALLBACK_BOUNDARY_MESSAGE),
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[RELIEFWEAVE] Unhandled application error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const safeMessage = toErrorMessage(this.state.errorMessage, FALLBACK_BOUNDARY_MESSAGE);

    return (
      <div className="min-h-dvh w-full bg-rw-bg text-rw-text flex items-center justify-center p-4 sm:p-6">
        <div
          role="alert"
          className="w-full max-w-lg rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-5 shadow-sm"
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-rw-danger-bg border border-rw-danger-border text-rw-danger">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-rw-highlight">
                {BRAND.name}
              </p>
              <h1 className="font-heading text-xl font-bold text-rw-text">
                Something went wrong
              </h1>
            </div>
          </div>

          <p className="text-base sm:text-sm text-rw-text-secondary leading-relaxed">
            {BRAND.name} ran into an unexpected error while rendering this page. Reload the page to
            try again.
          </p>

          <div className="rounded-lg border border-rw-danger-border bg-rw-danger-bg px-4 py-3 text-sm text-rw-danger break-words font-mono">
            {safeMessage}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Reload page</span>
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[44px] inline-flex items-center justify-center rounded-lg border border-rw-border bg-rw-surface-secondary px-4 py-2.5 text-sm font-medium text-rw-text hover:bg-rw-bg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
