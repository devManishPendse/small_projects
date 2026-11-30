import { useState } from 'react';
import { CalendarCheck, CalendarRange, HardDrive, Loader2, MessageSquareText } from 'lucide-react';
import { api } from '../api.js';
import Logo from './ui/Logo.jsx';
import ErrorBanner from './ui/ErrorBanner.jsx';

const VALUE_PROPS = [
  { icon: CalendarCheck, title: 'Google Calendar or a local calendar', text: 'Every task becomes a calendar event. Connect Google, or start right away with a built-in local calendar.' },
  { icon: MessageSquareText, title: 'Chat to create reminders', text: 'Just say "remind me to call Sam tomorrow at 5pm" and the assistant handles the rest.' },
  { icon: CalendarRange, title: 'A year at a glance', text: 'Browse month by month or zoom out to the year overview. Scheduling stays focused on the next month.' },
];

const AUTH_ERRORS = {
  access_denied: 'Google sign-in was cancelled. You can try again whenever you are ready.',
  invalid_state: 'Your sign-in session expired before it finished. Please try again.',
  missing_code: 'Google did not return a sign-in code. Please try again.',
  calendar_access_denied: 'TaskFlow needs permission to manage your calendar events. Please sign in again and tick the calendar permission.',
  no_refresh_token: 'Google did not grant lasting access. Remove TaskFlow from your Google account permissions, then sign in again.',
  not_configured: 'Google sign-in is not configured on this server.',
};

function describeAuthError(reason) {
  return AUTH_ERRORS[reason] ?? 'We could not complete the Google sign-in. Please try again.';
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.1 5.5c4.3-3.9 7.2-9.7 7.2-16.9z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.4-4.9 2.3-8.8 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export default function LoginScreen({ status, loadError, authError, onDismissAuthError, onRetry, onDemo }) {
  const [busy, setBusy] = useState(false);
  const [demoError, setDemoError] = useState(null);

  const googleMode = status?.mode === 'google';
  const showDemo = status && (status.mode === 'demo' || status.demoAllowed);

  const startDemo = async () => {
    setBusy(true);
    setDemoError(null);
    try {
      await onDemo();
    } catch (err) {
      setDemoError(err.message);
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <section className="login__brand" aria-labelledby="brand-heading">
        <Logo size="lg" />
        <div className="login__pitch">
          <h1 id="brand-heading" className="login__headline">
            Your calendar, turned into a calm to-do list.
          </h1>
          <ul className="login__props">
            {VALUE_PROPS.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <span className="login__prop-icon" aria-hidden="true">
                  <Icon size={18} />
                </span>
                <div>
                  <h2>{title}</h2>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="login__footnote">Tasks live in your calendar - Google Calendar when connected, otherwise the local calendar. TaskFlow keeps nothing else.</p>
      </section>

      <section className="login__panel">
        <div className="login__card">
          <h2 className="login__title">Welcome back</h2>
          <p className="login__subtitle">Sign in to see your tasks and reminders.</p>

          {authError && (
            <div className="login__alert">
              <ErrorBanner message={describeAuthError(authError)} onDismiss={onDismissAuthError} />
            </div>
          )}
          {loadError && (
            <div className="login__alert">
              <ErrorBanner message={loadError.message} onRetry={onRetry} />
            </div>
          )}
          {demoError && (
            <div className="login__alert">
              <ErrorBanner message={demoError} onDismiss={() => setDemoError(null)} />
            </div>
          )}

          {!status && !loadError && (
            <div className="login__loading" role="status">
              <Loader2 size={18} className="spin" aria-hidden="true" /> Checking your session...
            </div>
          )}

          {googleMode && (
            <a className="btn btn--lg btn--google" href={api.googleLoginUrl}>
              <GoogleMark />
              Continue with Google
            </a>
          )}

          {googleMode && showDemo && <div className="login__divider"><span>or</span></div>}

          {showDemo && (
            <>
              <button type="button" className={`btn btn--lg ${googleMode ? 'btn--secondary' : 'btn--primary'}`} onClick={startDemo} disabled={busy}>
                {busy ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <HardDrive size={18} aria-hidden="true" />}
                Use local calendar (no Google account needed)
              </button>
              {status.mode === 'demo' && (
                <p className="login__note">
                  Google credentials are not configured on this server, so TaskFlow uses a local calendar with a year of sample events. Your changes are saved on this server.
                </p>
              )}
            </>
          )}

          <p className="login__legal">TaskFlow only asks for access to your calendar events.</p>
        </div>
      </section>
    </main>
  );
}
