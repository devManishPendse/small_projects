import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import Landing from './components/Landing.jsx';
import PrHeader from './components/PrHeader.jsx';
import Sidebar from './components/Sidebar.jsx';
import DiffViewer from './components/DiffViewer.jsx';
import ReviewSummary from './components/ReviewSummary.jsx';
import PostDialog from './components/PostDialog.jsx';
import AccessDialog from './components/AccessDialog.jsx';
import { useToast } from './components/Toasts.jsx';
import { IconAlert, IconFile, IconInfo, IconSend } from './components/Icons.jsx';
import { api, setAccessToken } from './lib/api.js';
import { CATEGORIES, SEVERITIES, VERDICT_LABEL } from './lib/format.js';

const defaultFilters = () => ({
  severities: Object.fromEntries(SEVERITIES.map((s) => [s, true])),
  categories: Object.fromEntries(CATEGORIES.map((c) => [c, true])),
  onlyFindings: false,
});

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
const savedTheme = () => {
  try {
    const t = localStorage.getItem('prpilot.theme');
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
};

export default function App() {
  const { toast } = useToast();
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [theme, setTheme] = useState(() => savedTheme() ?? (prefersDark() ? 'dark' : 'light'));

  const [phase, setPhase] = useState('idle'); // idle | loading | ready
  const [loadError, setLoadError] = useState('');
  const [source, setSource] = useState(null);
  const [session, setSession] = useState(null);
  const [review, setReview] = useState({ status: 'idle' });
  const [verdict, setVerdict] = useState('comment');
  const [summary, setSummary] = useState('');
  const [excluded, setExcluded] = useState({});
  const [filters, setFilters] = useState(defaultFilters);
  const [collapsed, setCollapsed] = useState({});
  const [activePath, setActivePath] = useState(null);
  const [postOpen, setPostOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [needAccess, setNeedAccess] = useState(false);
  const abortRef = useRef(null);

  const loadHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
      setHealthError('');
    } catch (err) {
      setHealthError(err.message);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  // follow the OS theme until the user picks one explicitly
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const onChange = (e) => {
      if (!savedTheme()) setTheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setNeedAccess(true);
    window.addEventListener('prpilot:unauthorized', onUnauthorized);
    return () => window.removeEventListener('prpilot:unauthorized', onUnauthorized);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('prpilot.theme', next);
    } catch {
      /* ignore: preference just will not persist */
    }
  };

  const runReview = useCallback(
    async (req) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setReview({ status: 'running', startedAt: Date.now() });
      try {
        const data = await api.reviewPr(req, ac.signal);
        if (ac.signal.aborted) return;
        setReview({ status: 'done', data });
        setVerdict(data.verdict);
        setSummary(data.summary);
        setExcluded({});
        toast(data.stats.total ? `Review ready: ${data.stats.total} finding${data.stats.total === 1 ? '' : 's'}` : 'Review ready: no issues found', 'success');
      } catch (err) {
        if (err.name === 'AbortError') {
          setReview({ status: 'error', error: 'The review was cancelled.' });
          return;
        }
        setReview({ status: 'error', error: err.message });
      }
    },
    [toast],
  );

  const start = useCallback(
    async (req) => {
      abortRef.current?.abort();
      setLoadError('');
      setPhase('loading');
      setSource(req);
      try {
        const loaded = await api.loadPr(req);
        setSession(loaded);
        setFilters(defaultFilters());
        setCollapsed({});
        setActivePath(null);
        setExcluded({});
        setReview({ status: 'idle' });
        setPhase('ready');
        window.scrollTo({ top: 0 });
        runReview(req);
      } catch (err) {
        setLoadError(err.message);
        setPhase('idle');
      }
    },
    [runReview],
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setPhase('idle');
    setSession(null);
    setReview({ status: 'idle' });
    setLoadError('');
    setPostOpen(false);
  }, []);

  const findings = review.status === 'done' ? review.data.findings : [];
  const visible = useMemo(() => findings.filter((f) => filters.severities[f.severity] && filters.categories[f.category]), [findings, filters]);
  const findingsByFile = useMemo(() => {
    const map = new Map();
    for (const f of visible) map.set(f.file, [...(map.get(f.file) ?? []), f]);
    return map;
  }, [visible]);
  const includedCount = findings.filter((f) => !excluded[f.id]).length;

  const toggleFinding = useCallback((id) => setExcluded((prev) => ({ ...prev, [id]: !prev[id] })), []);
  const toggleCollapse = useCallback((path) => setCollapsed((prev) => ({ ...prev, [path]: !prev[path] })), []);

  const selectFile = useCallback(
    (index) => {
      const file = session.files[index];
      setCollapsed((prev) => ({ ...prev, [file.path]: false }));
      setActivePath(file.path);
      setFilesOpen(false);
      setFilters((f) => (f.onlyFindings && !(findingsByFile.get(file.path)?.length) ? { ...f, onlyFindings: false } : f));
      setTimeout(() => {
        const el = document.getElementById(`file-${index}`);
        if (!el) return;
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        el.querySelector('button')?.focus({ preventScroll: true });
      }, 30);
    },
    [session, findingsByFile],
  );

  const buildBody = useCallback(
    () => ({
      ...source,
      review: {
        verdict,
        summary,
        ...(review.data?.commitId ? { commitId: review.data.commitId } : {}),
        findings: findings.map((f) => ({ ...f, included: !excluded[f.id] })),
      },
    }),
    [source, verdict, summary, review.data, findings, excluded],
  );

  const reviewReady = review.status === 'done';

  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <Header health={health} theme={theme} onToggleTheme={toggleTheme} onReset={reset} inReview={phase === 'ready'} />

      <main id="main" className="main">
        {healthError && (
          <div className="banner banner-error" role="alert">
            <IconAlert size={16} />
            <span>{healthError}</span>
            <button type="button" className="link-btn" onClick={loadHealth}>Retry</button>
          </div>
        )}

        {phase !== 'ready' ? (
          <Landing health={health} busy={phase === 'loading'} error={loadError} onSubmit={start} onRetry={() => start(source)} />
        ) : (
          <div className="workspace">
            <PrHeader session={session} />

            {session.warnings?.length > 0 && (
              <ul className="notes" aria-label="Notices">
                {session.warnings.map((w) => (
                  <li key={w.message} className={`note note-${w.level}`}>
                    {w.level === 'warn' ? <IconAlert size={14} /> : <IconInfo size={14} />} {w.message}
                  </li>
                ))}
              </ul>
            )}

            <button type="button" className="btn btn-secondary files-toggle" aria-expanded={filesOpen} onClick={() => setFilesOpen((v) => !v)}>
              <IconFile size={14} /> Files &amp; filters ({session.files.length})
            </button>

            <div className="grid">
              <div className={`side-wrap ${filesOpen ? 'is-open' : ''}`}>
                <Sidebar
                  files={session.files}
                  findings={findings}
                  visible={visible}
                  filters={filters}
                  setFilters={setFilters}
                  activePath={activePath}
                  onSelect={selectFile}
                  onCollapseAll={() => setCollapsed(Object.fromEntries(session.files.map((f) => [f.path, true])))}
                  onExpandAll={() => setCollapsed({})}
                  reviewReady={reviewReady}
                />
              </div>

              <div className="content">
                <ReviewSummary
                  review={review}
                  verdict={verdict}
                  onVerdict={setVerdict}
                  summary={summary}
                  onSummary={setSummary}
                  onCancel={() => abortRef.current?.abort()}
                  onRetry={() => runReview(source)}
                  fileCount={session.files.length}
                />
                <DiffViewer
                  files={session.files}
                  findingsByFile={findingsByFile}
                  excluded={excluded}
                  onToggleFinding={toggleFinding}
                  collapsed={collapsed}
                  onToggleCollapse={toggleCollapse}
                  onlyFindings={filters.onlyFindings}
                />
              </div>
            </div>

            <div className="postbar" role="region" aria-label="Post review">
              <p>
                {reviewReady ? (
                  <>
                    <strong>{includedCount} of {findings.length}</strong> finding{findings.length === 1 ? '' : 's'} selected
                    <span className="muted"> &middot; posting as </span>
                    <span className={`verdict-pill verdict-${verdict}`}>{VERDICT_LABEL[verdict]}</span>
                  </>
                ) : (
                  <span className="muted">{review.status === 'running' ? 'Waiting for the review to finish…' : 'Run a review to enable posting.'}</span>
                )}
              </p>
              <button type="button" className="btn btn-primary" disabled={!reviewReady} onClick={() => setPostOpen(true)}>
                <IconSend size={15} /> Preview &amp; post review
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="app-footer">
        <span>PRPilot &middot; MIT licensed &middot; findings are suggestions, always use your judgement.</span>
      </footer>

      <PostDialog open={postOpen} onClose={() => setPostOpen(false)} buildBody={buildBody} verdict={verdict} />
      <AccessDialog
        open={needAccess}
        onClose={() => setNeedAccess(false)}
        onSave={(token) => {
          setAccessToken(token);
          setNeedAccess(false);
          loadHealth();
          toast('Access token saved. Try again.', 'info');
        }}
      />
    </>
  );
}
