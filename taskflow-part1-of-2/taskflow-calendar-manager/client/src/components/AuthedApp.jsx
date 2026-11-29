import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useTasks } from '../hooks/useTasks.js';
import { useChat } from '../hooks/useChat.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { local } from '../lib/storage.js';
import Sidebar, { VIEWS } from './Sidebar.jsx';
import Topbar from './Topbar.jsx';
import TasksView from './TasksView.jsx';
import CalendarView from './CalendarView.jsx';
import TaskDialog from './TaskDialog.jsx';
import ChatPanel from './ChatPanel.jsx';
import { useToast } from './Toasts.jsx';

const CHAT_OPEN_KEY = 'taskflow.chatOpen';

function useChatOpen(docked) {
  const [open, setOpen] = useState(() => {
    if (!docked) return false;
    const stored = local.get(CHAT_OPEN_KEY);
    return stored === null ? true : stored === 'true';
  });
  const set = useCallback((value) => {
    setOpen(value);
    local.set(CHAT_OPEN_KEY, String(value));
  }, []);
  return [open, set];
}

/**
 * Opening the assistant unmounts the FAB, and docked mode has no focus trap to hand focus back, so closing
 * would strand focus on <body>. Remembers which control opened the panel and refocuses it (or the visible
 * alternative) once the panel is gone.
 */
function useChatFocusReturn(chatOpen) {
  const fabRef = useRef(null);
  const toggleRef = useRef(null);
  const openerRef = useRef('toggle');
  const wasOpen = useRef(chatOpen);

  useEffect(() => {
    const justClosed = wasOpen.current && !chatOpen;
    wasOpen.current = chatOpen;
    if (!justClosed) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const order = openerRef.current === 'fab' ? [fabRef, toggleRef] : [toggleRef, fabRef];
    order.map((ref) => ref.current).find((el) => el && el.getClientRects().length > 0)?.focus();
  }, [chatOpen]);

  return { fabRef, toggleRef, openedFrom: (control) => { openerRef.current = control; } };
}

export default function AuthedApp({ status, theme, onCycleTheme, onSignOut }) {
  const toast = useToast();
  const tasks = useTasks(status.limits);
  const { limits } = tasks;
  const docked = useMediaQuery('(min-width: 1360px)');
  const drawer = useMediaQuery('(max-width: 899px)');
  const [view, setView] = useState('tasks');
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(null); // { task?, date? }
  const [chatOpen, setChatOpen] = useChatOpen(docked);

  const focusReturn = useChatFocusReturn(chatOpen);

  const chat = useChat({ owner: status.user?.email ?? 'demo', onTasksChanged: tasks.refresh });

  const navigate = (id) => {
    setView(id);
    setNavOpen(false);
  };

  // Stable callbacks keep the memoised rows and calendar cells from re-rendering on every parent render.
  const { setStatus, remove: removeTask } = tasks;
  const reportFailure = useCallback((err, failure) => {
    toast.error(err.code === 'NOT_FOUND' ? 'This task no longer exists, so it was removed from your list.' : `${failure} ${err.message}`);
  }, [toast]);
  const toggleDone = useCallback(async (task) => {
    try {
      await setStatus(task, task.status === 'done' ? 'open' : 'done');
    } catch (err) {
      reportFailure(err, 'Could not update the task, so it was restored.');
    }
  }, [setStatus, reportFailure]);
  const remove = useCallback(async (task) => {
    try {
      await removeTask(task);
      toast.success('Deleted from calendar');
    } catch (err) {
      reportFailure(err, 'Could not delete the task, so it was restored.');
    }
  }, [removeTask, toast, reportFailure]);
  const openCreate = useCallback((date) => setDialog({ date }), []);
  const openTask = useCallback((task) => setDialog({ task }), []);

  const signOut = async () => {
    chat.reset();
    await onSignOut();
  };

  const title = VIEWS.find((v) => v.id === view).label;
  const overlayChat = chatOpen && !docked;

  return (
    <div className={`app${chatOpen && docked ? ' app--chat' : ''}`}>
      <Sidebar
        view={view}
        onNavigate={navigate}
        limits={limits}
        mode={status.mode}
        drawer={drawer}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      <div className="app__main">
        <Topbar
          title={title}
          query={query}
          onQuery={setQuery}
          showMenuButton={drawer}
          onMenu={() => setNavOpen(true)}
          lastSynced={tasks.lastSynced}
          refreshing={tasks.refreshing}
          onRefresh={tasks.refresh}
          theme={theme}
          onCycleTheme={onCycleTheme}
          onNewTask={() => setDialog({})}
          chatOpen={chatOpen}
          onToggleChat={() => {
            focusReturn.openedFrom('toggle');
            setChatOpen(!chatOpen);
          }}
          chatToggleRef={focusReturn.toggleRef}
          user={status.user}
          mode={status.mode}
          onSignOut={signOut}
        />

        <main className="app__content" id="main" tabIndex={-1}>
          {view === 'tasks' ? (
            <TasksView
              tasks={tasks.tasks}
              loaded={tasks.loaded}
              error={tasks.error}
              onRetry={tasks.refresh}
              query={query}
              onQuery={setQuery}
              limits={limits}
              onCreate={openCreate}
              onEdit={openTask}
              onToggle={toggleDone}
              onDelete={remove}
            />
          ) : (
            <CalendarView
              tasks={tasks.tasks}
              limits={limits}
              query={query}
              onQuery={setQuery}
              error={tasks.error}
              onRetry={tasks.refresh}
              onCreate={openCreate}
              onOpenTask={openTask}
            />
          )}
        </main>
      </div>

      {chatOpen && (
        <>
          {overlayChat && <div className="scrim" onClick={() => setChatOpen(false)} aria-hidden="true" />}
          <ChatPanel chat={chat} provider={status.chat} overlay={overlayChat} onClose={() => setChatOpen(false)} />
        </>
      )}

      {!chatOpen && (
        <button
          ref={focusReturn.fabRef}
          type="button"
          className="fab"
          onClick={() => {
            focusReturn.openedFrom('fab');
            setChatOpen(true);
          }}
          aria-label="Open TaskFlow Assistant"
        >
          <MessageCircle size={22} aria-hidden="true" />
          <span className="fab__text">Ask assistant</span>
        </button>
      )}

      {dialog && (
        <TaskDialog
          key={dialog.task?.id ?? `new-${dialog.date ?? ''}`}
          task={dialog.task}
          defaultDate={dialog.date}
          limits={limits}
          mode={status.mode}
          onCreate={tasks.create}
          onUpdate={tasks.update}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
