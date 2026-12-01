import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as api from './api.js';
import Sidebar from './components/Sidebar.jsx';
import Viewer from './components/Viewer.jsx';
import Chat from './components/Chat.jsx';
import Welcome from './components/Welcome.jsx';
import { Toasts, ConfirmDialog } from './components/Overlays.jsx';
import { Logo, IconSun, IconMoon, IconMenu, IconX, IconBook, IconChat, IconUpload } from './components/Icons.jsx';
import { store } from './util.js';

const MAX_BYTES = 20 * 1024 * 1024;
const CHAT_KEY = (id) => `doctalk:chat:v1:${id}`;
let counter = 0;
const uid = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const IDLE_UPLOAD = { status: 'idle', progress: 0, name: '', error: '', file: null };
const FRESH_VIEW = { page: 1, mode: 'pdf', quote: null, terms: [], nonce: 0 };

function useTheme() {
  const [theme, setTheme] = useState(() => {
    const saved = document.documentElement.dataset.theme;
    return saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  });
  useEffect(() => {
    // Follow the OS setting until the user picks a theme explicitly.
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => { if (!store.get('doctalk:theme')) setTheme(e.matches ? 'dark' : 'light'); };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    store.set('doctalk:theme', next);
  };
  return [theme, toggle];
}

export default function App() {
  const [theme, toggleTheme] = useTheme();
  const [health, setHealth] = useState(null);
  const [docs, setDocs] = useState([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [fatal, setFatal] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [view, setView] = useState(FRESH_VIEW);
  const [chats, setChats] = useState({});
  const [streamingId, setStreamingId] = useState(null);
  const [suggestions, setSuggestions] = useState({ status: 'loading', questions: [] });
  const [upload, setUpload] = useState(IDLE_UPLOAD);
  const [toasts, setToasts] = useState([]);
  const [confirmDoc, setConfirmDoc] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [mobileView, setMobileView] = useState('chat');
  const [dragging, setDragging] = useState(false);
  const abortRef = useRef(null);
  const activeDoc = docs.find((d) => d.id === activeId) ?? null;
  const activeRef = useRef(null);
  activeRef.current = activeId;

  const toast = useCallback((text, kind = 'ok') => {
    const id = uid();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const copy = useCallback(async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied to clipboard');
    } catch {
      toast('Could not copy - select the text and copy manually', 'error');
    }
  }, [toast]);

  // ---------- boot ----------
  useEffect(() => {
    api.getHealth().then(setHealth).catch(() => setHealth({ ok: false, mode: 'demo', model: null }));
    api.listDocuments()
      .then((list) => {
        setDocs(list);
        const saved = store.get('doctalk:active');
        setActiveId(list.find((d) => d.id === saved)?.id ?? list[0]?.id ?? null);
      })
      .catch((e) => setFatal(e.message))
      .finally(() => setDocsLoading(false));
  }, []);

  // ---------- load the selected document ----------
  useEffect(() => {
    if (!activeId) { setDetail(null); return undefined; }
    store.set('doctalk:active', activeId);
    let cancelled = false;
    setView((v) => ({ ...FRESH_VIEW, mode: v.mode, nonce: v.nonce + 1 }));
    setDetail(null);
    setDetailLoading(true);
    api.getDocument(activeId).then((d) => !cancelled && setDetail(d)).catch((e) => !cancelled && toast(e.message, 'error')).finally(() => !cancelled && setDetailLoading(false));
    setSuggestions({ status: 'loading', questions: [] });
    api.getSuggestions(activeId)
      .then((s) => !cancelled && setSuggestions({ status: 'ready', questions: s.questions }))
      .catch(() => !cancelled && setSuggestions({ status: 'error', questions: [] }));
    setChats((c) => (c[activeId] ? c : { ...c, [activeId]: store.get(CHAT_KEY(activeId), []).map((m) => (m.status === 'streaming' ? { ...m, status: 'stopped' } : m)) }));
    return () => { cancelled = true; };
  }, [activeId, toast]);

  // ---------- persist chats (per document, in this browser only) ----------
  useEffect(() => {
    if (!activeId || streamingId === activeId || !chats[activeId]) return;
    store.set(CHAT_KEY(activeId), chats[activeId].slice(-40));
  }, [chats, activeId, streamingId]);

  // ---------- global drag & drop ----------
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e) => { if (hasFiles(e)) { depth += 1; setDragging(true); } };
    const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e) => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) setDragging(false); } };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      handleFilesRef.current([...e.dataTransfer.files]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  // Esc closes the mobile drawer
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => e.key === 'Escape' && setDrawer(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);

  // ---------- documents ----------
  const openDoc = useCallback((id, { fresh } = {}) => {
    abortRef.current?.abort();
    setStreamingId(null);
    setActiveId(id);
    setDrawer(false);
    setMobileView('chat');
    if (fresh) setChats((c) => ({ ...c, [id]: c[id] ?? [] }));
  }, []);

  const finishUpload = (doc) => {
    setUpload(IDLE_UPLOAD);
    setDocs((list) => [doc, ...list.filter((d) => d.id !== doc.id)]);
    openDoc(doc.id, { fresh: true });
    toast(doc.duplicate ? 'That PDF was already uploaded - opened it' : `Ready: ${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'} indexed`);
  };

  // Upload errors are shown in the library panel; on narrow screens that panel is a drawer, so open it.
  const failUpload = (error, file = null) => {
    setUpload({ ...IDLE_UPLOAD, error, file });
    if (activeRef.current) setDrawer(true);
  };

  const handleFiles = useCallback(async (files) => {
    const file = files?.[0];
    if (!file || upload.status === 'uploading' || upload.status === 'processing') return;
    if (files.length > 1) toast('One PDF at a time - using the first file');
    const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!looksPdf) return failUpload(`"${file.name}" is not a PDF. Only .pdf files are supported.`);
    if (file.size > MAX_BYTES) return failUpload(`"${file.name}" is ${(file.size / 1048576).toFixed(1)} MB. The limit is 20 MB.`);
    if (file.size === 0) return failUpload(`"${file.name}" is empty.`);
    setUpload({ status: 'uploading', progress: 0, name: file.name, error: '', file });
    try {
      const doc = await api.uploadDocument(file, {
        onProgress: (p) => setUpload((u) => ({ ...u, progress: p })),
        onProcessing: () => setUpload((u) => ({ ...u, status: 'processing' })),
      });
      finishUpload(doc);
    } catch (e) {
      failUpload(e.message, e.status === 0 ? file : null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upload.status]);
  const handleFilesRef = useRef(handleFiles);
  handleFilesRef.current = handleFiles;

  const handleSample = async () => {
    setUpload({ status: 'processing', progress: 1, name: 'sample PDF', error: '', file: null });
    try {
      finishUpload(await api.loadSample());
    } catch (e) {
      failUpload(e.message);
    }
  };

  const confirmDelete = async () => {
    const doc = confirmDoc;
    setConfirmDoc(null);
    try {
      await api.deleteDocument(doc.id);
      store.remove(CHAT_KEY(doc.id));
      const rest = docs.filter((d) => d.id !== doc.id);
      setDocs(rest);
      setChats((c) => { const { [doc.id]: _gone, ...others } = c; return others; });
      if (activeId === doc.id) openDoc(rest[0]?.id ?? null);
      toast('Document deleted');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // ---------- chat ----------
  const patchMsg = useCallback((docId, msgId, patch) => {
    setChats((c) => ({ ...c, [docId]: (c[docId] ?? []).map((m) => (m.id === msgId ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)) }));
  }, []);

  const goToCitation = useCallback((c, { switchView } = {}) => {
    setView((v) => ({ ...v, page: c.page, quote: c.quote, terms: c.terms ?? [], nonce: v.nonce + 1 }));
    if (switchView) setMobileView('doc');
  }, []);

  const ask = useCallback(async (question, baseMessages) => {
    const docId = activeRef.current;
    if (!docId) return;
    const prior = baseMessages ?? chats[docId] ?? [];
    const history = prior.filter((m) => m.content.trim() && (m.status === 'done' || m.status === 'stopped' || m.role === 'user')).slice(-8).map((m) => ({ role: m.role, content: m.content }));
    const userMsg = { id: uid(), role: 'user', content: question };
    const botMsg = { id: uid(), role: 'assistant', content: '', citations: [], status: 'streaming', stage: 'searching' };
    setChats((c) => ({ ...c, [docId]: [...prior, userMsg, botMsg] }));
    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingId(docId);

    let failed = false;
    const fail = (message) => { failed = true; patchMsg(docId, botMsg.id, { status: 'error', error: message }); };
    try {
      await api.askStream(docId, { question, history }, {
        onSources: () => patchMsg(docId, botMsg.id, { stage: 'writing' }),
        onToken: ({ text }) => patchMsg(docId, botMsg.id, (m) => ({ content: m.content + text })),
        onCitation: (c) => patchMsg(docId, botMsg.id, (m) => ({ citations: [...m.citations, c] })),
        onDone: (d) => {
          patchMsg(docId, botMsg.id, (m) => ({ status: 'done', content: d.answer || m.content, citations: d.citations ?? m.citations, found: d.found }));
          const first = d.citations?.[0];
          if (first && activeRef.current === docId) goToCitation(first, { switchView: false });
        },
        onError: ({ message }) => fail(message),
      }, controller.signal);
      if (!failed && controller.signal.aborted) patchMsg(docId, botMsg.id, { status: 'stopped' });
    } catch (e) {
      fail(e.message);
    } finally {
      setStreamingId((s) => (s === docId ? null : s));
      // Anything still marked streaming here ended without a "done" event.
      patchMsg(docId, botMsg.id, (m) => (m.status === 'streaming' ? { status: m.content ? 'stopped' : 'error', error: m.content ? undefined : 'The answer was interrupted. Please retry.' } : {}));
    }
  }, [chats, patchMsg, goToCitation]);

  const stop = () => abortRef.current?.abort();

  const retry = (msgId) => {
    const list = chats[activeId] ?? [];
    const i = list.findIndex((m) => m.id === msgId);
    if (i < 1) return;
    ask(list[i - 1].content, list.slice(0, i - 1));
  };

  const clearChat = () => {
    setChats((c) => ({ ...c, [activeId]: [] }));
    store.remove(CHAT_KEY(activeId));
  };

  const messages = chats[activeId] ?? [];
  const live = health?.mode === 'claude';

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <button type="button" className="icon-btn menu-btn" aria-label="Open documents" aria-expanded={drawer} onClick={() => setDrawer(true)}><IconMenu /></button>
        <div className="brand">
          <Logo />
          <span className="brand-name">DocTalk</span>
          <span className="brand-tag">Chat with your PDF</span>
        </div>
        <div className="top-actions">
          {health ? (
            <span className={`badge ${live ? 'live' : 'demo'}`} title={live ? `Answers written by ${health.model} with citations` : 'No ANTHROPIC_API_KEY set: answers are extracted from your document without an AI model'}>
              <i aria-hidden="true" />
              {live ? 'Live · Claude' : 'Demo mode'}
            </span>
          ) : <span className="skeleton pill badge-skel" aria-hidden="true" />}
          <button type="button" className="icon-btn" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme" onClick={toggleTheme}>
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </header>

      <div className={`shell${drawer ? ' drawer-open' : ''}`}>
        <aside className="side-wrap" aria-label="Document library">
          <button type="button" className="icon-btn drawer-close" aria-label="Close documents" onClick={() => setDrawer(false)}><IconX /></button>
          <Sidebar
            docs={docs}
            loading={docsLoading}
            activeId={activeId}
            onSelect={openDoc}
            onDelete={setConfirmDoc}
            onFiles={handleFiles}
            onSample={handleSample}
            upload={activeDoc ? upload : { ...upload, error: '' }}
            onRetryUpload={() => upload.file && handleFiles([upload.file])}
            onDismissUploadError={() => setUpload(IDLE_UPLOAD)}
          />
        </aside>
        <div className="scrim" onClick={() => setDrawer(false)} aria-hidden="true" />

        <main id="main" className="main" data-view={mobileView}>
          {fatal ? (
            <div className="welcome"><div className="welcome-card"><h1>Can't reach the server</h1><p className="lead">{fatal}</p><p className="fine center">Start it with <code>npm run dev</code> (or <code>./run.sh</code>) and reload this page.</p><button type="button" className="btn primary" onClick={() => location.reload()}>Reload</button></div></div>
          ) : docsLoading ? (
            <div className="boot" role="status"><span className="spinner lg" aria-hidden="true" /> Loading your documents…</div>
          ) : activeDoc ? (
            <>
              <Viewer doc={activeDoc} detail={detail} loading={detailLoading} view={view} onChange={(patch) => setView((v) => ({ ...v, ...patch, nonce: v.nonce + 1 }))} />
              <Chat
                doc={activeDoc}
                messages={messages}
                streaming={streamingId === activeId}
                suggestions={suggestions}
                onAsk={ask}
                onStop={stop}
                onRetry={retry}
                onClear={clearChat}
                onGoToCitation={goToCitation}
                onCopy={copy}
              />
            </>
          ) : (
            <Welcome onFiles={handleFiles} onSample={handleSample} upload={upload} onRetryUpload={() => upload.file && handleFiles([upload.file])} onDismissUploadError={() => setUpload(IDLE_UPLOAD)} />
          )}
        </main>
      </div>

      {activeDoc && (
        <nav className="tabbar" aria-label="Switch panel">
          <button type="button" aria-pressed={mobileView === 'chat'} onClick={() => setMobileView('chat')}><IconChat size={18} /> Chat</button>
          <button type="button" aria-pressed={mobileView === 'doc'} onClick={() => setMobileView('doc')}><IconBook size={18} /> Document</button>
        </nav>
      )}

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div><IconUpload size={32} /><strong>Drop your PDF to upload</strong><span>Max 20 MB</span></div>
        </div>
      )}
      {confirmDoc && <ConfirmDialog doc={confirmDoc} onCancel={() => setConfirmDoc(null)} onConfirm={confirmDelete} />}
      <Toasts toasts={toasts} />
    </div>
  );
}
