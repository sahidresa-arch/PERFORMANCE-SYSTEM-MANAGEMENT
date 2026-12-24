import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const origError = console.error;
console.error = (...args: unknown[]) => {
  origError.apply(console, args);
};

function clearDisposableLocalStorageCaches(includeSession = false) {
  const disposableKeys = [
    'cinema_xxi_user_inspections_overrides',
    'cinema_xxi_recent_inspections_v2',
    'cinema_xxi_users_list',
    'cinema_xxi_sync_timestamps_v5',
  ];
  for (const key of disposableKeys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  if (includeSession) {
    try {
      localStorage.removeItem('cinema_xxi_current_user');
    } catch {
      // ignore
    }
    try {
      sessionStorage.removeItem('cinema_xxi_current_user');
    } catch {
      // ignore
    }
  }
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      errorMsg: error?.message || 'Terjadi kesalahan saat memuat aplikasi.',
    };
  }

  componentDidCatch(error: Error) {
    origError('RootErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[#F8F9FC] text-slate-800 font-sans">
          <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 shadow-lg p-6 text-center space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold text-slate-900">
                Aplikasi Perlu Dimuat Ulang
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Terjadi kendala saat menampilkan halaman (misalnya penyimpanan browser penuh atau cache lama). Data utama Anda tetap aman.
              </p>
            </div>

            {this.state.errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-100 text-[11px] font-mono text-rose-700 break-all text-left">
                {this.state.errorMsg}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer transition"
              >
                Muat Ulang Halaman
              </button>
              <button
                type="button"
                onClick={() => {
                  clearDisposableLocalStorageCaches(false);
                  window.location.reload();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold cursor-pointer transition"
              >
                Bersihkan Cache Sementara &amp; Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => {
                  clearDisposableLocalStorageCaches(true);
                  window.location.reload();
                }}
                className="w-full py-2 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-[11px] font-semibold cursor-pointer transition"
              >
                Reset Sesi Login &amp; Muat Ulang
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
