import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { formatDiagnosticsBundle, recordDiagnostic } from '../lib/diagnostics';

interface Props {
  children: ReactNode;
  /** Changing this value (e.g. the URL) clears a previous error so navigating away recovers the app. */
  resetKey?: string;
}

/** Catches render errors so one broken page shows a message instead of a blank white screen. */
export class ErrorBoundary extends Component<Props, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unexpected render error'), copied: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
    recordDiagnostic({
      kind: 'ui_error',
      action: 'react.error_boundary',
      message: error?.message || 'React render exception',
      details: info.componentStack ? [info.componentStack.trim().slice(0, 180)] : undefined,
      reportToServer: true,
    });
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, copied: false });
  }

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    const requestId = error instanceof ApiError ? error.requestId : undefined;
    return (
      <div className="px-4">
        <div role="alert" className="mx-auto mt-16 max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/70 dark:bg-[#44242c]">
          <h2 className="text-lg font-semibold text-red-800 dark:text-[#ffb4bd]">Something went wrong on this page</h2>
          <p className="mt-2 text-sm text-red-700 dark:text-[#ffd3d8]">The rest of the admin console is unaffected. Try again, or go back to the dashboard.</p>
          <p className="mt-2 break-words text-xs text-red-700 dark:text-[#ffb4bd]">{String(error.message || 'Unknown error')}</p>
          {requestId && <p className="mt-1 text-xs font-mono text-red-700 dark:text-[#ffd3d8]">Reference: {requestId}</p>}
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button type="button" className="min-h-11 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700" onClick={() => this.setState({ error: null, copied: false })}>
              Try again
            </button>
            <a className="inline-flex min-h-11 items-center rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 dark:border-red-700 dark:text-[#ffb4bd]" href="/">
              Dashboard
            </a>
            <button
              type="button"
              className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 dark:border-red-700 dark:text-[#ffb4bd]"
              onClick={() => {
                void navigator.clipboard?.writeText(formatDiagnosticsBundle({ boundaryError: error.message })).catch(() => undefined);
                this.setState({ copied: true });
              }}
            >
              {copied ? 'Copied debug bundle' : 'Copy debug bundle'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
