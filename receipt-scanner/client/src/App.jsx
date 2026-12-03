import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Header from './components/Header.jsx';
import ScanView from './components/ScanView.jsx';
import ExpensesView from './components/ExpensesView.jsx';
import { ToastProvider, useToast } from './components/Toasts.jsx';
import { useScanQueue } from './hooks/useScanQueue.js';
import { useTheme } from './hooks/useTheme.js';
import { IconAlert } from './components/icons.jsx';

function Shell() {
  const toast = useToast();
  const [theme, toggleTheme] = useTheme();
  const [tab, setTab] = useState('scan');
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [samples, setSamples] = useState([]);
  const [samplesLoading, setSamplesLoading] = useState(true);
  const [version, setVersion] = useState(0);

  const loadHealth = useCallback(() => api.health().then((h) => { setHealth(h); setHealthError(''); }).catch((e) => setHealthError(e.message)), []);
  const bump = useCallback(() => { setVersion((v) => v + 1); loadHealth(); }, [loadHealth]);

  useEffect(() => { loadHealth(); }, [loadHealth]);
  useEffect(() => { api.samples().then(setSamples).catch(() => setSamples([])).finally(() => setSamplesLoading(false)); }, []);

  const q = useScanQueue({ toast, onSaved: bump });
  const goExpenses = useCallback(() => setTab('expenses'), []);
  const goScan = useCallback(() => setTab('scan'), []);

  // Scan + save every bundled sample (powers "Load sample expenses" on the empty Expenses page).
  const seedSamples = useCallback(async (onProgress) => {
    let done = 0;
    for (const s of samples) {
      const blob = await (await fetch(s.url)).blob();
      const scan = await api.scan(blob, s.file);
      await api.createExpense({ ...scan.extraction, source: scan.mode, imageId: scan.imageId });
      onProgress(++done);
    }
  }, [samples]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header tab={tab} setTab={setTab} health={health} expenseCount={health?.expenses || 0} scanCount={q.queue.filter((i) => i.status !== 'saved').length} theme={theme} onToggleTheme={toggleTheme} />
      <main id="main" className="app-main" tabIndex={-1}>
        {healthError && (
          <div className="alert alert-error" role="alert">
            <IconAlert size={18} /><span>{healthError}</span>
            <button type="button" className="btn btn-sm" onClick={loadHealth}>Retry</button>
          </div>
        )}
        {/* The scan view stays mounted (just hidden) so an in-progress scan queue survives tab switches. */}
        <div hidden={tab !== 'scan'}>
          <ScanView q={q} samples={samples} samplesLoading={samplesLoading} health={health} goExpenses={goExpenses} />
        </div>
        {tab === 'expenses' && <ExpensesView samples={samples} version={version} onChanged={bump} goScan={goScan} seedSamples={seedSamples} />}
      </main>
      <footer className="app-footer">
        <span>ReceiptLens · {health?.mode === 'claude' ? `reading receipts with ${health.model}` : 'demo mode, sample extraction'}</span>
        <span>Your receipts are stored locally in <code>server/data</code>.</span>
      </footer>
    </>
  );
}

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}
