import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { session } from '../lib/storage.js';

const KEY = 'taskflow.chat';
const HISTORY_TURNS = 10;
const MAX_STORED = 60;

let nextId = 0;
const newId = () => `m${Date.now().toString(36)}${nextId++}`;

function load(owner) {
  try {
    const saved = JSON.parse(session.get(KEY) ?? 'null');
    return saved?.owner === owner && Array.isArray(saved.messages) ? saved.messages : [];
  } catch {
    return [];
  }
}

/**
 * Conversation state. Messages: { id, role: 'user'|'assistant', content, actions?, provider?, error?, retryText? }.
 * Kept in React state and mirrored to sessionStorage (scoped to the signed-in user).
 */
export function useChat({ owner, onTasksChanged }) {
  const [messages, setMessages] = useState(() => load(owner));
  const [sending, setSending] = useState(false);
  const messagesRef = useRef(messages);
  const changedRef = useRef(onTasksChanged);

  useEffect(() => {
    messagesRef.current = messages;
    changedRef.current = onTasksChanged;
    session.set(KEY, JSON.stringify({ owner, messages: messages.slice(-MAX_STORED) }));
  }, [messages, owner, onTasksChanged]);

  const exchange = useCallback(async (text, history) => {
    setSending(true);
    try {
      const res = await api.chat(text, history);
      setMessages((list) => [
        ...list,
        { id: newId(), role: 'assistant', content: res.reply, actions: res.actions ?? [], provider: res.provider },
      ]);
      if (res.tasksChanged) changedRef.current?.();
    } catch (err) {
      setMessages((list) => [
        ...list,
        { id: newId(), role: 'assistant', content: err.message, error: true, retryText: text, history },
      ]);
    } finally {
      setSending(false);
    }
  }, []);

  const send = useCallback(
    (text) => {
      const content = text.trim();
      if (!content || sending) return;
      const history = messagesRef.current
        .filter((m) => !m.error)
        .slice(-HISTORY_TURNS)
        .map(({ role, content: body }) => ({ role, content: body }));
      setMessages((list) => [...list, { id: newId(), role: 'user', content }]);
      exchange(content, history);
    },
    [exchange, sending],
  );

  const retry = useCallback(
    (errorId) => {
      const failed = messagesRef.current.find((m) => m.id === errorId);
      if (!failed || sending) return;
      setMessages((list) => list.filter((m) => m.id !== errorId));
      exchange(failed.retryText, failed.history);
    },
    [exchange, sending],
  );

  const reset = useCallback(() => {
    setMessages([]);
    session.remove(KEY);
  }, []);

  return { messages, sending, send, retry, reset };
}
