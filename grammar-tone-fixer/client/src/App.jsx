import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import Segmented from './components/Segmented.jsx';
import DiffText from './components/DiffText.jsx';
import Stats from './components/Stats.jsx';
import ChangeList from './components/ChangeList.jsx';
import HistoryDrawer from './components/HistoryDrawer.jsx';
import Toasts from './components/Toasts.jsx';
import { AlertIcon, CheckIcon, CopyIcon, EditIcon, RefreshIcon, ReplaceIcon, SparkIcon, Spinner } from './components/Icons.jsx';
import { AUDIENCES, INTENSITY, MODES } from './lib/modes.js';
import { SAMPLES } from './lib/samples.js';
import { diffWords } from './lib/diff.js';
import { countWords, textStats } from './lib/stats.js';
import { getHealth, rewriteText } from './api.js';
import {
  loadDraft, loadHistory, loadPrefs, loadTheme, pushHistory, saveDraft, saveHistory, savePrefs, saveTheme,
} from './lib/storage.js';

const DEFAULT_MAX_CHARS = 8000;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const SHORTCUT = isMac ? '⌘↵' : 'Ctrl+Enter';

function systemTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export default function App() {
  const initial = useMemo(() => loadPrefs(), []);
  const [text, setText] = useState(() => loadDraft());
  const [mode, setMode] = useState(initial.mode);
  const [intensity, setIntensity] = useState(initial.intensity);
  const [audience, setAudience] = useState(initial.audience);

  const [status, setStatus] = useState('idle'); // idle | loading | error
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { rewritten, changes, source, model, ms, input: {...} }
  const [view, setView] = useState('diff'); // diff | clean
  const [editing, setEditing] = useState(false);

  const [health, setHealth] = useState(null);
  const [history, setHistory] = useState(() => loadHistory());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => loadTheme() || systemTheme());

  const textareaRef = useRef(null);
  const historyButtonRef = useRef(null);
  const abortRef = useRef(null);
  const lastPayloadRef = useRef(null);
  const toastId = useRef(0);

  // ---- theme ------------------------------------------------------------------------------
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const onChange = () => { if (!loadTheme()) setTheme(mq.matches ? 'dark' : 'light'); };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    saveTheme(next);
  };

  // ---- health / persistence ---------------------------------------------------------------
  useEffect(() => {
    const ctl = new AbortController();
    getHealth(ctl.signal).then(setHealth).catch((e) => { if (e.name !== 'AbortError') setHealth({ error: true }); });
    return () => ctl.abort();
  }, []);
  useEffect(() => { savePrefs({ mode, intensity, audience }); }, [mode, intensity, audience]);
  useEffect(() => {
    const t = setTimeout(() => saveDraft(text), 400);
    return () => clearTimeout(t);
  }, [text]);

  const toast = useCallback((message, kind = 'success') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  // ---- core action ------------------------------------------------------------------------
  const polish = useCallback(async (override) => {
    const payload = {
      text: override?.text ?? text,
      mode: override?.mode ?? mode,
      intensity: override?.intensity ?? intensity,
      audience: override?.audience ?? audience,
    };
    if (!payload.text.trim()) {
      toast('Paste or type some text first', 'error');
      textareaRef.current?.focus();
      return;
    }
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    lastPayloadRef.current = payload;
    setStatus('loading');
    setError('');
    try {
      const data = await rewriteText(payload, ctl.signal);
      if (ctl.signal.aborted) return;
      const next = { ...data, input: payload, rid: Date.now() };
      setResult(next);
      setView('diff');
      setEditing(false);
      setStatus('idle');
      setHistory((h) => {
        const list = pushHistory(h, {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ts: Date.now(),
          ...payload,
          input: payload.text,
          result: { rewritten: data.rewritten, changes: data.changes, source: data.source, model: data.model, ms: data.ms, notice: data.notice },
        });
        saveHistory(list);
        return list;
      });
      const n = data.changes.reduce((s, c) => s + (c.count || 1), 0);
      toast(data.notice ? 'Text left unchanged (English only in demo mode)' : n ? `Done: ${n} edit${n === 1 ? '' : 's'} made` : 'Done: nothing needed fixing');
    } catch (e) {
      if (e.name === 'AbortError') return;
      setStatus('error');
      setError(e.message || 'Something went wrong. Please try again.');
    }
  }, [text, mode, intensity, audience, toast]);

  // Ctrl/Cmd+Enter anywhere on the page
  const polishRef = useRef(polish);
  polishRef.current = polish;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        polishRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  // ---- derived ----------------------------------------------------------------------------
  const fresh = Boolean(result) && result.input.text === text;
  const settingsChanged = Boolean(result) && fresh
    && (result.input.mode !== mode || (mode !== 'grammar' && (result.input.intensity !== intensity || result.input.audience !== audience)));
  const diff = useMemo(() => (result ? diffWords(result.input.text, result.rewritten) : null), [result]);
  const showDiffLeft = Boolean(result) && fresh && view === 'diff' && !editing;
  const beforeStats = useMemo(() => (result ? textStats(result.input.text) : null), [result]);
  const afterStats = useMemo(() => (result ? textStats(result.rewritten) : null), [result]);
  const maxChars = health?.maxChars || DEFAULT_MAX_CHARS;
  const inputWords = countWords(text);
  const modeInfo = MODES.find((m) => m.id === mode);
  const grammarOnly = mode === 'grammar';
  const loading = status === 'loading';
  const totalEdits = result ? result.changes.reduce((s, c) => s + (c.count || 1), 0) : 0;

  // ---- handlers ---------------------------------------------------------------------------
  const loadSample = (s) => {
    setText(s.text);
    setMode(s.mode);
    setEditing(false);
    polish({ text: s.text, mode: s.mode });
  };
  const clearAll = () => {
    abortRef.current?.abort();
    setText('');
    setResult(null);
    setStatus('idle');
    setError('');
    setEditing(false);
    textareaRef.current?.focus();
  };
  const startEditing = () => {
    setEditing(true);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };
  const copyResult = async () => {
    if (!result) return;
    const ok = await copyToClipboard(result.rewritten);
    toast(ok ? 'Copied to clipboard' : 'Copy failed. Select the text and copy manually.', ok ? 'success' : 'error');
  };
  const replaceOriginal = () => {
    if (!result) return;
    setText(result.rewritten);
    setEditing(true);
    toast('Original replaced with the rewrite');
    setTimeout(() => textareaRef.current?.focus(), 0);
  };
  const restore = (entry) => {
    const input = { text: entry.input, mode: entry.mode, intensity: entry.intensity, audience: entry.audience };
    setText(entry.input);
    setMode(entry.mode);
    setIntensity(entry.intensity);
    setAudience(entry.audience);
    setResult({ ...entry.result, input, rid: Date.now() });
    setStatus('idle');
    setError('');
    setView('diff');
    setEditing(false);
    setHistoryOpen(false);
    toast('Restored from history');
  };
  const deleteEntry = (id) => setHistory((h) => { const list = h.filter((e) => e.id !== id); saveHistory(list); return list; });
  const clearHistory = () => { setHistory([]); saveHistory([]); toast('History cleared'); };
  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
    setTimeout(() => historyButtonRef.current?.focus(), 0);
  }, []);

  const intensityInfo = INTENSITY.find((i) => i.value === intensity);

  return (
    <div className="app">
      <a className="skip-link" href="#editor">Skip to editor</a>
      <Header
        health={health}
        theme={theme}
        onToggleTheme={toggleTheme}
        historyCount={history.length}
        onOpenHistory={() => setHistoryOpen(true)}
        historyButtonRef={historyButtonRef}
      />

      <main className="container main" id="editor">
        {/* ---------- controls ---------- */}
        <section className="card controls" aria-label="Rewrite settings">
          <div className="control control-mode">
            <span className="control-label" id="mode-label">Rewrite as</span>
            <Segmented label="Rewrite mode" options={MODES} value={mode} onChange={setMode} className="seg-modes" />
            <p className="control-hint" id="mode-hint">{modeInfo.hint}</p>
          </div>

          <div className="control control-intensity">
            <label className="control-label" htmlFor="intensity">
              Intensity <span className="control-value">{intensityInfo.label}</span>
            </label>
            <input
              id="intensity"
              className="slider"
              type="range"
              min="1"
              max="3"
              step="1"
              value={intensity}
              disabled={grammarOnly}
              onChange={(e) => setIntensity(Number(e.target.value))}
              aria-valuetext={`${intensityInfo.label}: ${intensityInfo.hint}`}
            />
            <div className="slider-scale" aria-hidden="true"><span>Light</span><span>Balanced</span><span>Strong</span></div>
          </div>

          <div className="control control-audience">
            <label className="control-label" htmlFor="audience">Audience</label>
            <select id="audience" className="select" value={audience} disabled={grammarOnly} onChange={(e) => setAudience(e.target.value)}>
              {AUDIENCES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            {grammarOnly && <p className="control-hint">Not used when only fixing grammar.</p>}
          </div>

          <div className="control control-run">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => polish()} disabled={loading} aria-describedby="shortcut-hint">
              {loading ? <Spinner /> : <SparkIcon />}
              {loading ? 'Polishing' : 'Polish text'}
            </button>
            <p className="control-hint" id="shortcut-hint"><kbd>{SHORTCUT}</kbd> to run</p>
          </div>
        </section>

        {/* ---------- original / result ---------- */}
        <section className="panels" aria-label="Original and rewritten text">
          <div className="card panel">
            <header className="panel-head">
              <h2 className="panel-title">Original</h2>
              {showDiffLeft && <span className="legend"><del>removed</del></span>}
              <div className="panel-actions">
                {showDiffLeft && (
                  <button type="button" className="btn btn-quiet btn-sm" onClick={startEditing}><EditIcon width={15} height={15} /> Edit</button>
                )}
                {text && <button type="button" className="btn btn-quiet btn-sm" onClick={clearAll}>Clear</button>}
              </div>
            </header>
            <div className="panel-body">
              {showDiffLeft ? (
                <div className="textview" tabIndex={0} aria-label="Original text, removed words highlighted">
                  <DiffText ops={diff.ops} side="a" />
                </div>
              ) : (
                <>
                  <label htmlFor="source-text" className="sr-only">Text to rewrite</label>
                  <textarea
                    id="source-text"
                    ref={textareaRef}
                    className="textarea"
                    value={text}
                    maxLength={maxChars}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={'Paste or type the text you want to improve.\n\nTip: try one of the examples below.'}
                    spellCheck={false}
                  />
                </>
              )}
            </div>
            <footer className="panel-foot">
              <span className="counts" aria-live="off">
                {inputWords} {inputWords === 1 ? 'word' : 'words'} &middot; {text.length.toLocaleString()} / {maxChars.toLocaleString()} chars
              </span>
              <span className="samples">
                <span className="samples-label">Try an example:</span>
                {SAMPLES.map((s) => (
                  <button key={s.id} type="button" className="btn btn-chip" onClick={() => loadSample(s)} disabled={loading} title={s.blurb}>
                    {s.label}
                  </button>
                ))}
              </span>
            </footer>
          </div>

          <div className="card panel panel-result">
            <header className="panel-head">
              <h2 className="panel-title">Result</h2>
              {result && (
                <Segmented
                  label="Result view"
                  size="sm"
                  value={view}
                  onChange={(v) => { setView(v); if (v === 'diff') setEditing(false); }}
                  options={[{ id: 'diff', label: 'Diff' }, { id: 'clean', label: 'Clean' }]}
                />
              )}
              {result && view === 'diff' && <span className="legend"><ins>added</ins></span>}
              <div className="panel-actions">
                <button type="button" className="btn btn-quiet btn-sm" onClick={copyResult} disabled={!result}><CopyIcon width={15} height={15} /> Copy</button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={replaceOriginal} disabled={!result}><ReplaceIcon width={15} height={15} /> Replace original</button>
              </div>
            </header>

            <div className="panel-body" aria-live="polite" aria-busy={loading}>
              {loading && (
                <div className="skeleton" aria-label="Rewriting your text">
                  {[92, 100, 78, 96, 60, 88, 70].map((w, i) => <span key={i} className="skel-line" style={{ width: `${w}%` }} />)}
                </div>
              )}
              {!loading && status === 'error' && (
                <div className="notice notice-error" role="alert">
                  <AlertIcon />
                  <div>
                    <strong>Could not rewrite your text</strong>
                    <p>{error}</p>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => polish(lastPayloadRef.current || undefined)}>
                      <RefreshIcon width={15} height={15} /> Try again
                    </button>
                  </div>
                </div>
              )}
              {!loading && status !== 'error' && !result && (
                <div className="empty">
                  <div className="empty-art" aria-hidden="true"><SparkIcon width={26} height={26} /></div>
                  <h3>Your polished text appears here</h3>
                  <p className="muted">Pick a tone, paste your text and press <kbd>{SHORTCUT}</kbd>. Or start with an example:</p>
                  <ul className="sample-cards">
                    {SAMPLES.map((s) => (
                      <li key={s.id}>
                        <button type="button" className="sample-card" onClick={() => loadSample(s)}>
                          <span className="sample-title">{s.label}</span>
                          <span className="sample-blurb">{s.blurb}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!loading && status !== 'error' && result && (
                <>
                  {result.notice && <div className="notice notice-info" role="status"><span>{result.notice}</span></div>}
                  {!fresh && (
                    <div className="notice notice-info">
                      <span>The text changed since this rewrite.</span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => polish()}>Rewrite again</button>
                    </div>
                  )}
                  {settingsChanged && (
                    <div className="notice notice-info">
                      <span>Settings changed since this rewrite.</span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => polish()}>Apply</button>
                    </div>
                  )}
                  <div className="textview" tabIndex={0} aria-label={view === 'diff' ? 'Rewritten text, added words highlighted' : 'Rewritten text'}>
                    {view === 'diff' ? <DiffText ops={diff.ops} side="b" /> : result.rewritten}
                  </div>
                </>
              )}
            </div>

            <footer className="panel-foot">
              {result ? (
                <span className={`source source-${result.source}`}>
                  <CheckIcon width={14} height={14} />
                  {result.source === 'claude'
                    ? `Claude (${result.model}) · ${(result.ms / 1000).toFixed(1)} s`
                    : `Demo engine: rule-based edits, not an AI model · ${result.ms} ms`}
                </span>
              ) : (
                <span className="muted small">
                  {health?.mode === 'claude' ? 'Rewrites are generated by Claude.' : 'Demo mode: a built-in rule engine edits your text offline. Add an API key for Claude rewrites.'}
                </span>
              )}
            </footer>
          </div>
        </section>

        {result && beforeStats && afterStats && (
          <Stats before={beforeStats} after={afterStats} changeCount={totalEdits} />
        )}
        {result && <ChangeList changes={result.changes} total={totalEdits} key={result.rid} />}
      </main>

      <footer className="app-footer">
        <div className="container footer-inner">
          <span>PolishPen &middot; React, Express and Claude</span>
          <span className="muted">Your text goes only to your own server{health?.mode === 'claude' ? ' and the Anthropic API' : ''}.</span>
        </div>
      </footer>

      <HistoryDrawer
        open={historyOpen}
        entries={history}
        onClose={closeHistory}
        onRestore={restore}
        onDelete={deleteEntry}
        onClear={clearHistory}
      />
      <Toasts toasts={toasts} />
    </div>
  );
}
