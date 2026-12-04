/**
 * Top-level render error boundary.
 *
 * A crash in any screen must never leave a blank white page (or a half-rendered wallet). This
 * catches render/lifecycle exceptions, keeps the vault sealed (the component never touches the
 * session), and offers a clean reload. The error text itself is never rendered — only a fixed
 * message — so a provider payload cannot inject content into the recovery screen.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Injectable for tests. */
  onError?: ((error: Error, info: ErrorInfo) => void) | undefined;
}

interface ErrorBoundaryState {
  crashed: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { crashed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { crashed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  private reload = (): void => {
    try {
      window.location.reload();
    } catch {
      // Nothing else to do if the runtime forbids reload.
    }
  };

  override render(): ReactNode {
    if (!this.state.crashed) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="error-boundary"
        className="flex min-h-[100dvh] w-full flex-col items-center justify-center gap-4 bg-canvas px-6 text-center text-ink"
      >
        <h1 className="text-[20px] font-extrabold tracking-[-0.02em]">Something went wrong</h1>
        <p className="max-w-[320px] text-[13px] leading-relaxed text-ink-2">
          The wallet hit an unexpected error. Your keys stay sealed on this device — nothing was
          sent. Reload to continue.
        </p>
        <button
          type="button"
          onClick={this.reload}
          className="btn-primary-gloss pressable min-h-12 w-full max-w-[280px] rounded-[18px] px-5 text-[15px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
        >
          Reload
        </button>
      </div>
    );
  }
}
