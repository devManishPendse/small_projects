import Logo from './Logo.jsx';
import { IconMoon, IconSun } from './icons.jsx';

export default function Header({ tab, setTab, health, expenseCount, theme, onToggleTheme, scanCount }) {
  const live = health?.mode === 'claude';
  return (
    <header className="app-header">
      <div className="header-inner">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); setTab('scan'); }} aria-label="ReceiptLens home">
          <Logo size={32} />
          <span className="brand-name">Receipt<span>Lens</span></span>
        </a>

        <nav className="tabs" aria-label="Main">
          <button type="button" className="tab" aria-current={tab === 'scan' ? 'page' : undefined} onClick={() => setTab('scan')}>
            Scan{scanCount > 0 && <span className="count">{scanCount}</span>}
          </button>
          <button type="button" className="tab" aria-current={tab === 'expenses' ? 'page' : undefined} onClick={() => setTab('expenses')}>
            Expenses{expenseCount > 0 && <span className="count">{expenseCount}</span>}
          </button>
        </nav>

        <div className="header-right">
          {health && (
            <span
              className={`mode-badge ${live ? 'is-live' : 'is-demo'}`}
              title={live ? `Receipts are read by Claude (${health.model})` : 'No ANTHROPIC_API_KEY found: uploads are matched to built-in sample extractions'}
            >
              <span className="mode-dot" aria-hidden="true" />
              {live ? 'Live · Claude' : 'Demo mode'}
            </span>
          )}
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </div>
    </header>
  );
}
