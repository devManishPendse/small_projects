import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown from './Markdown.jsx';
import CitationPopover from './CitationPopover.jsx';
import { IconSend, IconStop, IconCopy, IconRefresh, IconSpark, IconAlert, IconChat } from './Icons.jsx';

const MAX_LEN = 1000;

function Assistant({ msg, onCite, onRetry, onCopy }) {
  const streaming = msg.status === 'streaming';
  const empty = !msg.content.trim();
  return (
    <div className="msg assistant">
      <div className="avatar" aria-hidden="true"><IconSpark size={14} /></div>
      <div className="bubble-wrap">
        <div className={`bubble${msg.status === 'error' ? ' has-error' : ''}`}>
          {streaming && empty ? (
            <div className="thinking" role="status">
              <span className="dots" aria-hidden="true"><i /><i /><i /></span>
              {msg.stage === 'writing' ? 'Writing the answer…' : 'Searching the document…'}
            </div>
          ) : (
            <>
              <Markdown text={msg.content} citations={msg.citations} onCite={onCite} />
              {streaming && <span className="caret" aria-hidden="true" />}
            </>
          )}
          {msg.status === 'error' && (
            <div className="inline-error" role="alert">
              <IconAlert size={16} />
              <span>{msg.error || 'Something went wrong.'}</span>
              <button type="button" className="btn ghost small" onClick={() => onRetry(msg.id)}><IconRefresh size={14} /> Retry</button>
            </div>
          )}
          {msg.status === 'stopped' && <p className="stopped">Stopped</p>}
        </div>

        {(msg.status === 'done' || msg.status === 'stopped') && (
          <div className="msg-foot">
            {msg.status === 'done' && msg.citations?.length > 0 && (
              <div className="sources" aria-label="Sources">
                <span className="sources-label">Sources</span>
                {msg.citations.map((c) => (
                  <button key={c.n} type="button" className="source-chip" aria-haspopup="dialog" onClick={(e) => onCite(c, e.currentTarget)}>
                    <span className="n">{c.n}</span> Page {c.page}
                  </button>
                ))}
              </div>
            )}
            {msg.status === 'done' && msg.found === false && (
              <p className="not-found-hint">Nothing in this document matched, so no sources are shown.</p>
            )}
            {msg.content.trim() && (
              <button type="button" className="icon-btn small copy-btn" aria-label="Copy answer" title="Copy answer" onClick={() => onCopy(msg.content)}><IconCopy size={15} /></button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Chat({ doc, messages, streaming, suggestions, onAsk, onStop, onRetry, onClear, onGoToCitation, onCopy }) {
  const [text, setText] = useState('');
  const [pop, setPop] = useState(null); // { citation, anchor }
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stick = useRef(true);

  // Keep the newest content in view while streaming, unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const onScroll = () => {
    const el = listRef.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useEffect(() => { setPop(null); setText(''); stick.current = true; }, [doc.id]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const submit = (e) => {
    e?.preventDefault();
    const q = text.trim();
    if (!q || streaming) return;
    setText('');
    stick.current = true;
    onAsk(q);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };

  const openCite = useCallback((citation, anchor) => {
    setPop((p) => (p && p.citation.n === citation.n && p.anchor === anchor ? null : { citation, anchor }));
    onGoToCitation(citation, { switchView: false });
  }, [onGoToCitation]);
  const closePop = useCallback((restore) => {
    setPop((p) => { if (restore && p?.anchor?.isConnected) p.anchor.focus(); return null; });
  }, []);

  const empty = messages.length === 0;

  return (
    <section className="chat" aria-label="Chat">
      <div className="chat-bar">
        <h2><IconChat size={18} /> Ask about this document</h2>
        {!empty && <button type="button" className="btn ghost small" onClick={onClear} disabled={streaming}>Clear chat</button>}
      </div>

      <div className="messages" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation">
        {empty ? (
          <div className="chat-empty">
            <div className="empty-art" aria-hidden="true"><IconSpark size={22} /></div>
            <h3>What would you like to know?</h3>
            <p>Answers come only from <strong>{doc.name}</strong>, each with numbered citations that jump to the page.</p>
            <div className="suggestions" aria-busy={suggestions.status === 'loading'}>
              <span className="sugg-label">Try asking</span>
              {suggestions.status === 'loading' && [70, 85, 60].map((w, i) => <span key={i} className="skeleton pill" style={{ width: `${w}%` }} />)}
              {suggestions.status === 'ready' && suggestions.questions.map((q) => (
                <button key={q} type="button" className="sugg" onClick={() => onAsk(q)} disabled={streaming}>{q}</button>
              ))}
              {suggestions.status === 'error' && <p className="muted">Couldn't generate suggestions - just type your own question.</p>}
            </div>
          </div>
        ) : (
          messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="msg user"><div className="bubble">{m.content}</div></div>
            ) : (
              <Assistant key={m.id} msg={m} onCite={openCite} onRetry={onRetry} onCopy={onCopy} />
            ),
          )
        )}
      </div>

      {pop && (
        <CitationPopover
          citation={pop.citation}
          anchor={pop.anchor}
          docName={doc.name}
          onClose={closePop}
          onGo={(c) => { onGoToCitation(c, { switchView: true }); closePop(); }}
          onCopy={onCopy}
        />
      )}

      <form className="composer" onSubmit={submit}>
        <label htmlFor="question" className="sr-only">Ask a question about {doc.name}</label>
        <textarea
          id="question"
          ref={inputRef}
          rows={1}
          value={text}
          maxLength={MAX_LEN}
          placeholder="Ask a question about this PDF…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {streaming ? (
          <button type="button" className="btn stop" onClick={onStop} aria-label="Stop generating"><IconStop size={16} /> Stop</button>
        ) : (
          <button type="submit" className="btn primary send" disabled={!text.trim()} aria-label="Send question"><IconSend size={18} /></button>
        )}
        <p className="composer-hint">
          <span>Enter to send · Shift+Enter for a new line</span>
          {text.length > MAX_LEN * 0.8 && <span className="count-warn">{text.length}/{MAX_LEN}</span>}
        </p>
      </form>
    </section>
  );
}
