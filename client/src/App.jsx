import React, { useCallback, useEffect, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import Generator from './components/Generator.jsx';
import Overview from './components/Overview.jsx';
import QuizRunner from './components/QuizRunner.jsx';
import Results, { scoreRun } from './components/Results.jsx';
import AnswerKey from './components/AnswerKey.jsx';
import PrintSheet from './components/PrintSheet.jsx';
import Toasts from './components/Toasts.jsx';
import { createQuiz, getHealth, getTopics, matchTopic } from './api.js';
import { addRecent, clearRecent, loadPrefs, loadRecent, recordScore, removeRecent, savePrefs } from './lib/storage.js';

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [topics, setTopics] = useState({ topics: [], limits: null });
  const [prefs, setPrefs] = useState(loadPrefs);
  const [recent, setRecent] = useState(loadRecent);
  const [view, setView] = useState('home'); // home | ready | quiz | results | key
  const [keyBack, setKeyBack] = useState('ready');
  const [quiz, setQuiz] = useState(null);
  const [run, setRun] = useState(null); // { questions, retry }
  const [result, setResult] = useState(null); // { questions, answers, durationSec }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') || systemTheme());
  const abortRef = useRef(null);
  const mainRef = useRef(null);
  const firstRender = useRef(true);

  useEffect(() => {
    getHealth().then(setHealth).catch(() => setHealth({ mode: 'demo', model: null }));
    getTopics().then(setTopics).catch(() => {});
  }, []);

  // Move focus to the page content when the view changes (screen readers + keyboard users)
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [view]);

  const toast = useCallback((msg, kind = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('quizforge.theme', next); } catch { /* storage unavailable */ }
  };

  const updatePrefs = (patch) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePrefs(next);
  };

  const generate = async (payload) => {
    if (abortRef.current && busy) return; // ignore a second submit while a request is in flight
    setError(null);
    setBusy(true);
    updatePrefs({ difficulty: payload.difficulty, count: payload.count });
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      // Demo mode with no usable source text relies on the built-in bank: check the topic first so an unknown
      // one shows the suggestions without sending a request that is bound to fail.
      const minSource = topics?.limits?.minSourceChars ?? 60;
      if (health && health.mode !== 'claude' && payload.topic && payload.sourceText.length < minSource) {
        const m = await matchTopic(payload.topic, { signal: ctrl.signal });
        if (!m.matched) { setError({ message: m.message, suggestions: m.suggestions }); return; }
      }
      const q = await createQuiz(payload, { signal: ctrl.signal });
      setQuiz(q);
      setRecent(addRecent(q));
      setView('ready');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError({ message: err.message, suggestions: err.suggestions });
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => { abortRef.current?.abort(); setBusy(false); };

  const openRecent = (r) => { setQuiz(r.quiz); setView('ready'); };
  const start = (questions = quiz.questions, retry = false) => { setRun({ questions, retry, id: Date.now() }); setResult(null); setView('quiz'); };

  const finish = ({ answers, durationSec }) => {
    const res = { questions: run.questions, answers, durationSec };
    setResult(res);
    if (!run.retry) setRecent(recordScore(quiz.id, scoreRun(res.questions, answers).percent));
    setView('results');
  };

  const showKey = (back) => { setKeyBack(back); setView('key'); };
  const home = () => { setView('home'); };

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to content</a>
      <Header health={health} theme={theme} onToggleTheme={toggleTheme} onHome={home} />
      <main id="main" ref={mainRef} tabIndex={-1} className="app-main">
        {view === 'home' && (
          <Generator
            health={health}
            topics={topics.topics}
            limits={topics.limits}
            busy={busy}
            error={error}
            prefs={prefs}
            recent={recent}
            onGenerate={generate}
            onCancel={cancel}
            onOpenRecent={openRecent}
            onRemoveRecent={(id) => setRecent(removeRecent(id))}
            onClearRecent={() => { setRecent(clearRecent()); toast('Recent quizzes cleared'); }}
            onDismissError={() => setError(null)}
          />
        )}
        {view === 'ready' && quiz && (
          <Overview
            quiz={quiz}
            settings={prefs}
            onSettings={(s) => updatePrefs({ feedback: s.feedback, timer: s.timer })}
            onStart={() => start()}
            onKey={() => showKey('ready')}
            onNew={home}
            onToast={toast}
          />
        )}
        {view === 'quiz' && run && (
          <QuizRunner
            key={run.id}
            title={quiz.title}
            questions={run.questions}
            settings={prefs}
            retry={run.retry}
            onFinish={finish}
            onQuit={() => setView('ready')}
          />
        )}
        {view === 'results' && result && (
          <Results
            quiz={quiz}
            result={result}
            retry={run?.retry}
            onRetryWrong={(qs) => start(qs, true)}
            onRetakeAll={() => start()}
            onKey={() => showKey('results')}
            onNew={home}
            onToast={toast}
          />
        )}
        {view === 'key' && quiz && <AnswerKey quiz={quiz} onBack={() => setView(keyBack === 'results' && result ? 'results' : 'ready')} onToast={toast} />}
      </main>
      <footer className="app-footer">
        <span>QuizForge &middot; React + Node.js + Claude</span>
        <span>Quizzes are saved only in this browser</span>
      </footer>
      {quiz && view !== 'home' && view !== 'quiz' && <PrintSheet quiz={quiz} />}
      <Toasts toasts={toasts} />
    </>
  );
}
