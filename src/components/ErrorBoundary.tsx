import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected editor error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Editor ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0C0A14] text-[#F1EEFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#13101E] border border-white/10 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-white">Pro Video Studio</h2>
            <p className="text-sm text-slate-400 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white rounded-lg transition-colors"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
