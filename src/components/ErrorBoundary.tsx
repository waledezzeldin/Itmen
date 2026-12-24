import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected error' };
  }

  componentDidCatch(error: Error) {
    console.error('Etamman UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg)] text-[var(--ink)]">
          <div className="max-w-md w-full bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <h2 className="text-xl font-semibold">حصلت مشكلة بسيطة · Something went wrong</h2>
            <p className="text-sm text-[var(--ink-2)] leading-relaxed">
              تقدر تعيد المحاولة دلوقتي. بياناتك محفوظة بأمان.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-[14px] bg-[var(--primary)] text-[var(--on-primary)] font-medium min-h-[48px] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
              <span>إعادة تحميل · Reload</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
