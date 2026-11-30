import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from './hooks/useAuth.js';
import { useTheme } from './hooks/useTheme.js';
import { ToastProvider } from './components/Toasts.jsx';
import LoginScreen from './components/LoginScreen.jsx';
import AuthedApp from './components/AuthedApp.jsx';

/** Reads ?auth=error&reason=... left by the OAuth redirect, then cleans the URL. */
function consumeAuthError() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('auth') !== 'error') return null;
  const reason = params.get('reason') ?? 'unknown';
  window.history.replaceState(null, '', window.location.pathname);
  return reason;
}

export default function App() {
  const auth = useAuth();
  const { theme, cycle } = useTheme();
  const [authError, setAuthError] = useState(consumeAuthError);

  const { status } = auth;
  if (status?.authenticated) {
    return (
      <ToastProvider>
        <AuthedApp status={status} theme={theme} onCycleTheme={cycle} onSignOut={auth.logout} />
      </ToastProvider>
    );
  }

  if (!status && !auth.error) {
    return (
      <div className="splash" role="status">
        <Loader2 size={24} className="spin" aria-hidden="true" />
        <span className="sr-only">Loading TaskFlow</span>
      </div>
    );
  }

  return (
    <LoginScreen
      status={status}
      loadError={auth.error}
      authError={authError}
      onDismissAuthError={() => setAuthError(null)}
      onRetry={auth.retry}
      onDemo={auth.demoLogin}
    />
  );
}
