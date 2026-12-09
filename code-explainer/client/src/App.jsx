import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { detectLanguage, explainCode, getHealth, getLanguages, getSamples } from './api.js';
import { load, save } from './storage.js';
import { useTheme } from './useTheme.js';
import Header from './components/Header.jsx';
import CodeEditor from './components/CodeEditor.jsx';
import CodeView from './components/CodeView.jsx';
import LevelPicker from './components/LevelPicker.jsx';
import Results from './components/Results.jsx';
import EmptyState from './components/EmptyState.jsx';
import Skeleton from './components/Skeleton.jsx';
import Toasts from './components/Toasts.jsx';
import HelpDialog from './components/HelpDialog.jsx';
import { AlertIcon, ChevronLeftIcon, ChevronRightIcon, EditIcon, PlayIcon, RetryIcon, TrashIcon, CloseIcon } from './components/Icons.jsx';

const FALLBACK_LEVELS = [
  { id: 'eli5', label: 'ELI5', hint: 'Explain like I am five' },
  { id: 'beginner', label: 'Beginner', hint: 'New to programming' },
  { id: 'intermediate', label: 'Intermediate', hint: 'Comfortable developer' },
  { id: 'expert', label: 'Expert', hint: 'Senior engineer' },
];

let toastId = 0;

export default function App() {
  const { theme, toggle } = useTheme();
  const [health, setHealth] = useState(null);
  const [bootError, setBootError] = useState('');
  const [config, setConfig] = useState({ languages: [], levels: FALLBACK_LEVELS, maxCodeChars: 30000 });
  const [samples, setSamples] = useState([]);
  const [samplesLoading, setSamplesLoading] = useState(true);

  const [code, setCode] = useState(() => load('codelens-code', ''));
  const [language, setLanguage] = useState(() => load('codelens-lang', 'auto'));
  const [level, setLevel] = useState(() => load('codelens-level', 'intermediate'));
  const [view, setView] = useState('edit');
  const [status, setStatus] = useState('idle');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState(null);
  const [detected, setDetected] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [copied, setCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const abortRef = useRef(null);
  const resultsRef = useRef(null);
  const editorWrapRef = useRef(null);

  const toast = useCallback((text, kind = 'ok') => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2400);
  }, []);

  // ---- boot: health, languages, samples
  const boot = useCallback(() => {
    setBootError('');
    setSamplesLoading(true);
    Promise.all([getHealth(), getLanguages(), getSamples()])
      .then(([h, c, s]) => { setHealth(h); setConfig(c); setSamples(s.samples); })
      .catch((e) => setBootError(e.message))
      .finally(() => setSamplesLoading(false));
  }, []);
  useEffect(() => { boot(); }, [boot]);

  // ---- remember preferences and the draft
  useEffect(() => { save('codelens-lang', language); }, [language]);
  useEffect(() => { save('codelens-level', level); }, [level]);
  useEffect(() => { const t = setTimeout(() => save('codelens-code', code.slice(0, 60000)), 400); return () => clearTimeout(t); }, [code]);

  // ---- language auto-detect (debounced) while editing
  useEffect(() => {
    if (language !== 'auto' || view !== 'edit' || !code.trim()) { setDetected(null); return undefined; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      detectLanguage(code, ctl.signal).then((d) => setDetected(d.language)).catch(() => {});
    }, 350);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [code, language, view]);

  const languageLabel = useCallback((id) => config.languages.find((l) => l.id === id)?.label ?? id, [config.languages]);
  const knownLang = view === 'view' && result ? result.meta.language : detected;
  const autoLabel = knownLang ? `Auto · ${languageLabel(knownLang).split(' / ')[0]}` : 'Auto-detect';

  // ---- explain
  const run = useCallback(async (override = {}) => {
    const src = override.code ?? code;
    const lang = override.language ?? language;
    const lvl = override.level ?? level;
    if (!src.trim()) {
      toast('Paste some code first, or try an example.', 'warn');
      editorWrapRef.current?.querySelector('textarea')?.focus();
      return;
    }
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setStatus('loading');
    setError('');
    setFocus(null);
    try {
      const data = await explainCode({ code: src, language: lang, level: lvl }, ctl.signal);
      setResult({ ...data, code: src.replace(/\s+$/, '') });
      setStatus('success');
      setView('view');
      if (window.matchMedia?.('(max-width: 979px)').matches) setTimeout(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError(err.message || 'Something went wrong.');
      setStatus('error');
    }
  }, [code, language, level, toast]);

  const cancel = () => {
    abortRef.current?.abort();
    setStatus(result ? 'success' : 'idle');
    toast('Cancelled');
  };

  const loadSample = (s) => {
    setCode(s.code);
    setLanguage('auto');
    setView('edit');
    run({ code: s.code, language: 'auto' });
  };

  const clearAll = () => {
    abortRef.current?.abort();
    setCode(''); setResult(null); setStatus('idle'); setError(''); setFocus(null); setView('edit'); setDetected(null);
    editorWrapRef.current?.querySelector('textarea')?.focus();
  };

  // ---- walkthrough focus
  const steps = result?.explanation.steps ?? [];
  const activeRange = focus?.step != null ? steps[focus.step]?.lines ?? null : focus?.range ?? null;
  const selectStep = (i) => setFocus((f) => (f?.step === i ? null : { step: i }));
  const selectRange = (r) => setFocus((f) => (f?.range && f.range[0] === r[0] && f.range[1] === r[1] ? null : { range: r }));
  const stepNav = (dir) => {
    if (!steps.length) return;
    const withLines = steps.map((s, i) => (s.lines ? i : -1)).filter((i) => i >= 0);
    const cur = focus?.step != null ? withLines.indexOf(focus.step) : -1;
    const next = cur === -1 ? (dir > 0 ? 0 : withLines.length - 1) : Math.min(withLines.length - 1, Math.max(0, cur + dir));
    setFocus({ step: withLines[next] });
  };
  const lineClick = (n) => {
    let best = -1;
    steps.forEach((s, i) => { if (s.lines && n >= s.lines[0] && n <= s.lines[1] && (best === -1 || s.lines[1] - s.lines[0] < steps[best].lines[1] - steps[best].lines[0])) best = i; });
    setFocus(best >= 0 ? { step: best } : { range: [n, n] });
  };

  // ---- export
  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(result.markdown);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = result.markdown; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { toast('Copy failed. Select the text manually.', 'warn'); document.body.removeChild(ta); return; }
      document.body.removeChild(ta);
    }
    setCopied(true);
    toast('Copied Markdown to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };
  const downloadMarkdown = () => {
    const url = URL.createObjectURL(new Blob([result.markdown], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'codelens-explanation.md';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast('Downloaded codelens-explanation.md');
  };

  const stale = view === 'edit' && result && (code.replace(/\s+$/, '') !== result.code || level !== result.meta.level);
  const loading = status === 'loading';
  const overLimit = code.length > config.maxCodeChars;
  const lineCount = code ? code.replace(/\s+$/, '').split('\n').length : 0;
  const announcement = loading ? 'Explaining your code…' : status === 'success' && result ? `Explanation ready with ${result.explanation.steps.length} steps.` : status === 'error' ? `Error: ${error}` : '';

  const stepLabel = useMemo(() => {
    if (!activeRange) return `${steps.length} step${steps.length === 1 ? '' : 's'}`;
    const where = activeRange[0] === activeRange[1] ? `Line ${activeRange[0]}` : `Lines ${activeRange[0]}-${activeRange[1]}`;
    return focus?.step != null ? `Step ${focus.step + 1} of ${steps.length} · ${where}` : where;
  }, [activeRange, focus, steps.length]);

  return (
    <div className="app">
      <a className="skip-link" href="#workspace">Skip to content</a>
      <Header health={health} theme={theme} onToggleTheme={toggle} onHelp={() => setHelpOpen(true)} />

      {bootError ? (
        <div className="banner banner-error" role="alert">
          <AlertIcon width={18} height={18} />
          <span>{bootError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={boot}><RetryIcon width={16} height={16} />Retry</button>
        </div>
      ) : null}

      <main id="workspace" className="workspace">
        {/* ---------------- left: code ---------------- */}
        <section className="panel code-panel" aria-labelledby="code-title">
          <div className="panel-head">
            <h2 id="code-title" className="panel-title">Code</h2>
            <div className="toolbar">
              <label className="field">
                <span className="sr-only">Language</span>
                <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
                  <option value="auto">{autoLabel}</option>
                  {config.languages.map((l) => (<option key={l.id} value={l.id}>{l.label}</option>))}
                </select>
              </label>
              <label className="field">
                <span className="sr-only">Load an example</span>
                <select value="" onChange={(e) => { const s = samples.find((x) => x.id === e.target.value); if (s) loadSample(s); }} aria-label="Load an example" disabled={!samples.length}>
                  <option value="">Examples…</option>
                  {samples.map((s) => (<option key={s.id} value={s.id}>{s.title}</option>))}
                </select>
              </label>
              {view === 'view' ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setView('edit')}><EditIcon width={16} height={16} />Edit code</button>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll} disabled={!code && !result}><TrashIcon width={16} height={16} />Clear</button>
              )}
            </div>
          </div>

          <div className="code-area" ref={editorWrapRef}>
            {view === 'view' && result ? (
              <CodeView code={result.code} language={result.meta.language} activeRange={activeRange} markers={result.explanation.bugs} onLineClick={lineClick} />
            ) : (
              <CodeEditor value={code} onChange={setCode} onSubmit={run} />
            )}
          </div>

          {view === 'view' && result ? (
            <div className="step-bar" role="group" aria-label="Walkthrough navigation">
              <span className="step-bar-label" aria-live="polite">{stepLabel}</span>
              <div className="step-bar-actions">
                <button type="button" className="icon-btn" onClick={() => stepNav(-1)} aria-label="Previous step"><ChevronLeftIcon /></button>
                <button type="button" className="icon-btn" onClick={() => stepNav(1)} aria-label="Next step"><ChevronRightIcon /></button>
                <button type="button" className="icon-btn" onClick={() => setFocus(null)} aria-label="Clear highlight" disabled={!focus}><CloseIcon /></button>
              </div>
            </div>
          ) : (
            <p id="code-hint" className={`code-hint${overLimit ? ' is-error' : ''}`}>
              {overLimit ? `Too long: ${code.length.toLocaleString('en-US')} of ${config.maxCodeChars.toLocaleString('en-US')} characters.` : `${lineCount} line${lineCount === 1 ? '' : 's'} · ${code.length.toLocaleString('en-US')} characters${stale ? ' · changed since the last explanation' : ''}`}
            </p>
          )}

          <div className="panel-foot">
            <LevelPicker levels={config.levels} value={level} onChange={setLevel} disabled={loading} />
            <div className="foot-actions">
              {loading ? (
                <button type="button" className="btn btn-secondary" onClick={cancel}><CloseIcon width={16} height={16} />Cancel</button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={() => run()} disabled={loading || overLimit}>
                {loading ? <span className="spinner" aria-hidden="true" /> : <PlayIcon width={16} height={16} />}
                {loading ? 'Explaining…' : result && view === 'view' ? 'Explain again' : 'Explain code'}
              </button>
            </div>
          </div>
        </section>

        {/* ---------------- right: explanation ---------------- */}
        <section className="panel result-panel" aria-label="Explanation" ref={resultsRef}>
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
          {loading ? (
            <>
              <div className="loading-note"><span className="spinner" aria-hidden="true" /> {health?.mode === 'claude' ? 'Claude is reading your code…' : 'Analysing your code…'}</div>
              <Skeleton />
            </>
          ) : status === 'error' ? (
            <div className="card error-card" role="alert">
              <div className="error-icon"><AlertIcon width={24} height={24} /></div>
              <h2>We could not explain that</h2>
              <p>{error}</p>
              <button type="button" className="btn btn-primary" onClick={() => run()}><RetryIcon width={16} height={16} />Try again</button>
            </div>
          ) : status === 'success' && result ? (
            <Results result={result} activeStep={focus?.step ?? null} activeRange={activeRange} onSelectStep={selectStep} onSelectRange={selectRange} onCopy={copyMarkdown} onDownload={downloadMarkdown} copied={copied} />
          ) : (
            <EmptyState samples={samples} onSample={loadSample} loadingSamples={samplesLoading} />
          )}
        </section>
      </main>

      <footer className="app-footer">
        <span>CodeLens</span>
        <span aria-hidden="true">·</span>
        <span>{health?.mode === 'claude' ? `Explanations by ${health.model}` : 'Demo mode: offline rule-based explanations'}</span>
      </footer>

      <Toasts toasts={toasts} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} health={health} />
    </div>
  );
}
