import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  private handleResetAndReload = () => {
    try {
      window.localStorage.removeItem('bruno_gagnant_profile_v2');
      window.localStorage.removeItem('bruno_gagnant_selected_matches_v2');
      window.localStorage.removeItem('bruno_gagnant_saved_articles_v2');
      window.localStorage.removeItem('bruno_gagnant_mastered_tips_v2');
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F7F5] text-[#0F1F18] p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-center">
            <h1 className="font-display text-xl font-extrabold">
              BRUNO GAGNANT — Incident d’affichage détecté
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Une erreur locale d’affichage est survenue dans votre navigateur. Vos données
              serveur et votre abonnement ne sont pas affectés.
            </p>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              Recharger BRUNO GAGNANT
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
