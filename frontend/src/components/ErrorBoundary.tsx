import React from 'react';
import { reportClientError } from '../lib/api';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.'
    };
  }

  componentDidCatch(error: Error): void {
    reportClientError(error, 'ErrorBoundary');
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-khata-bg flex items-center justify-center p-6">
          <div className="khata-card max-w-md w-full p-6 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-vermilion-soft text-vermilion flex items-center justify-center font-mono text-sm font-medium">
              !
            </div>
            <div>
              <h1 className="text-lg font-medium text-ink-primary">Something interrupted this screen</h1>
              <p className="text-sm text-ink-secondary mt-1">
                Your ledger data is safe on the server. Reload to continue.
              </p>
              {this.state.message && (
                <p className="text-xs font-mono text-ink-muted mt-2 break-words">
                  {this.state.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary w-full"
            >
              Reload VyapaarFlow
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
