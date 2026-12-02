import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || 'অপ্রত্যাশিত সমস্যা হয়েছে।';
    const isQuotaError = msg.toLowerCase().includes('quota exceeded');
    return {
      hasError: true,
      errorMessage: msg,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center p-4">
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {this.state.isQuotaError
                    ? 'দৈনিক ডাটাবেস সীমা অতিক্রম করেছে'
                    : 'অ্যাপটি লোড করতে সমস্যা হয়েছে'}
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {this.state.isQuotaError
                    ? 'আজকের ফ্রি টিয়ার Firestore ব্যবহারের সীমা শেষ হয়েছে। আগামীকাল আবার স্বয়ংক্রিয়ভাবে চালু হবে।'
                    : 'ডাটা সিঙ্ক বা পারমিশন সংক্রান্ত সমস্যা দেখা দিয়েছে। পেজ রিলোড করে আবার চেষ্টা করুন।'}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-mono-num text-slate-600 break-all max-h-32 overflow-y-auto">
              {this.state.errorMessage}
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className="w-4 h-4" />
              আবার চেষ্টা করুন
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
