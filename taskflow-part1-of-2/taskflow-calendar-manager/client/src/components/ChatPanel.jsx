import { useEffect, useRef, useState } from 'react';
import { Bot, Eraser, Send, Sparkles, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import ChatMessage from './ChatMessage.jsx';

const MAX_LENGTH = 1000;

const SUGGESTIONS = [
  'Remind me to call Sam tomorrow at 5pm',
  'What is on my calendar this week?',
  'Add a high priority task to send the report on Friday',
];

const PROVIDER_LABEL = { claude: 'AI', rules: 'Smart rules' };

function Typing() {
  return (
    <div className="msg msg--bot">
      <div className="msg__bubble typing" aria-hidden="true">
        <span /><span /><span />
      </div>
      <span className="sr-only">TaskFlow Assistant is typing</span>
    </div>
  );
}

function Composer({ onSend, disabled }) {
  const [text, setText] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);

  // Hand focus back to the input once a reply has arrived.
  const wasDisabled = useRef(false);
  useEffect(() => {
    if (wasDisabled.current && !disabled) ref.current?.focus({ preventScroll: true });
    wasDisabled.current = disabled;
  }, [disabled]);

  const submit = () => {
    if (!text.trim() || disabled) return;
    onSend(text);
    setText('');
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="sr-only" htmlFor="chat-input">Message the assistant</label>
      <textarea
        id="chat-input"
        ref={ref}
        rows={1}
        value={text}
        maxLength={MAX_LENGTH}
        disabled={disabled}
        placeholder="Ask me to create a reminder..."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        data-autofocus
      />
      <div className="composer__foot">
        <span className={`composer__count${text.length > MAX_LENGTH * 0.9 ? ' is-near' : ''}`} aria-live="off">
          {text.length}/{MAX_LENGTH}
        </span>
        <span className="composer__hint">Enter to send</span>
        <button type="submit" className="btn btn--primary btn--sm composer__send" disabled={disabled || !text.trim()}>
          <Send size={14} aria-hidden="true" /> Send
        </button>
      </div>
    </form>
  );
}

export default function ChatPanel({ chat, provider, overlay, onClose }) {
  const { messages, sending, send, retry, reset } = chat;
  const panelRef = useRef(null);
  const endRef = useRef(null);
  useFocusTrap(panelRef, overlay, onClose);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, sending]);

  const lastProvider = [...messages].reverse().find((m) => m.provider)?.provider ?? provider;
  const empty = messages.length === 0;

  // <aside> may not carry role=dialog, so only the docked panel is a complementary landmark.
  const Root = overlay ? 'div' : 'aside';

  return (
    <Root
      ref={panelRef}
      className={`chat${overlay ? ' chat--overlay' : ''}`}
      role={overlay ? 'dialog' : undefined}
      aria-modal={overlay ? 'true' : undefined}
      aria-label="TaskFlow Assistant"
      tabIndex={-1}
    >
      <div className="chat__header">
        <span className="chat__avatar" aria-hidden="true"><Bot size={18} /></span>
        <div className="chat__who">
          <h2 className="chat__name">TaskFlow Assistant</h2>
          {lastProvider && (
            <span className={`chat__badge chat__badge--${lastProvider}`}>
              <Sparkles size={11} aria-hidden="true" /> {PROVIDER_LABEL[lastProvider] ?? lastProvider}
            </span>
          )}
        </div>
        {!empty && (
          <button type="button" className="icon-btn" onClick={reset} aria-label="Clear conversation" title="Clear conversation">
            <Eraser size={16} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close assistant">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="chat__scroll">
        <div className="chat__log" role="log" aria-live="polite" aria-relevant="additions">
          <div className="msg msg--bot">
            <div className="msg__bubble">
              <p className="msg__text">
                Hi! I can create reminders and tasks in your calendar, show what is coming up, and mark things done. I can schedule up to 1 month ahead.
              </p>
            </div>
          </div>
          {messages.map((m) => (
            <ChatMessage key={m.id} message={m} onRetry={retry} disabled={sending} />
          ))}
          {sending && <Typing />}
          <div ref={endRef} />
        </div>

        {empty && (
          <div className="chat__suggestions" aria-label="Suggestions">
            <p className="chat__suggest-label">Try asking</p>
            {SUGGESTIONS.map((text) => (
              <button key={text} type="button" className="suggestion" onClick={() => send(text)} disabled={sending}>
                {text}
              </button>
            ))}
          </div>
        )}
      </div>

      <Composer onSend={send} disabled={sending} />
    </Root>
  );
}
