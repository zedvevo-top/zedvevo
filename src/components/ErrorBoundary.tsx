import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { getIsAdminDiagnosticMode } from '../lib/supabaseAuthCompat';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    if (!getIsAdminDiagnosticMode()) {
      return {
        hasError: true,
        message: 'Something went wrong while loading this view. Please reload Zedvevo to continue.',
      };
    }

    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error) {
        readable = `${parsed.error} (${parsed.operationType || 'operation'} on ${parsed.path || 'database'})`;
      }
    } catch {
      // Keep plain error message for admin
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#05050A] flex items-center justify-center p-6">
          <div className="bg-[#11111A] rounded-3xl max-w-md w-full p-8 shadow-xl border border-white/10 text-center space-y-4">
            <div className="w-14 h-14 bg-[#C8F900]/15 text-[#C8F900] border border-[#C8F900]/30 rounded-2xl flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold text-white">Something went wrong</h2>
            <p className="text-sm text-zinc-400 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold text-sm px-5 py-2.5 rounded-full transition-colors"
            >
              <RotateCcw className="w-4 h-4" /> Reload Zedvevo
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
