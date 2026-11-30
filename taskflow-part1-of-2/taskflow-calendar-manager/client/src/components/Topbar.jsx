import { Menu, Monitor, Moon, MessageCircle, Plus, RefreshCw, Search, Sun } from 'lucide-react';
import { relativeSince } from '../lib/dates.js';
import { useNow } from '../hooks/useNow.js';
import ModeBadge from './ModeBadge.jsx';
import UserMenu from './UserMenu.jsx';

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor };
const THEME_LABEL = { light: 'Light', dark: 'Dark', system: 'System' };
const NEXT_THEME = { light: 'dark', dark: 'system', system: 'light' };

export default function Topbar({
  title, query, onQuery, showMenuButton, onMenu,
  lastSynced, refreshing, onRefresh,
  theme, onCycleTheme, onNewTask, chatOpen, onToggleChat, chatToggleRef,
  user, mode, onSignOut,
}) {
  const now = useNow();
  const syncText = relativeSince(lastSynced, now);
  const ThemeIcon = THEME_ICON[theme];

  return (
    <>
      <header className="topbar">
        {showMenuButton && (
          <button type="button" className="icon-btn" onClick={onMenu} aria-label="Open navigation">
            <Menu size={20} aria-hidden="true" />
          </button>
        )}
        <h1 className="topbar__title">{title}</h1>
        <span className="topbar__mode">
          <ModeBadge mode={mode} />
        </span>

        <div className="topbar__spacer" />

        <label className="search topbar__search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search tasks</span>
          <input type="search" placeholder="Search tasks" value={query} onChange={(e) => onQuery(e.target.value)} />
        </label>

        <button
          type="button"
          className="btn btn--ghost topbar__sync"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={`Refresh from ${mode === 'demo' ? 'the local calendar' : 'Google Calendar'}. ${syncText}`}
          title={syncText}
        >
          <RefreshCw size={16} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
          <span className="topbar__sync-text">{refreshing ? 'Syncing...' : syncText}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onCycleTheme}
          aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
          title={`Theme: ${THEME_LABEL[theme]}`}
        >
          <ThemeIcon size={18} aria-hidden="true" />
        </button>

        <button
          ref={chatToggleRef}
          type="button"
          className={`icon-btn topbar__chat${chatOpen ? ' is-active' : ''}`}
          onClick={onToggleChat}
          aria-pressed={chatOpen}
          aria-label="Toggle assistant"
          title="Assistant"
        >
          <MessageCircle size={18} aria-hidden="true" />
        </button>

        <button type="button" className="btn btn--primary topbar__new" onClick={onNewTask} aria-label="New task">
          <Plus size={18} aria-hidden="true" />
          <span className="topbar__new-text">New task</span>
        </button>

        <UserMenu user={user} onSignOut={onSignOut} />
      </header>
      <div className="mode-strip">
        <ModeBadge mode={mode} />
      </div>
    </>
  );
}
