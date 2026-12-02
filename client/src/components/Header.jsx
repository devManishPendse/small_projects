import React from 'react';
import Logo from './Logo.jsx';
import Icon from './Icon.jsx';

export default function Header({ health, theme, onToggleTheme, onHome }) {
  const live = health?.mode === 'claude';
  return (
    <header className="app-header">
      <div className="header-inner">
        <button type="button" className="brand" onClick={onHome} aria-label="QuizForge home">
          <Logo />
          <span className="brand-name">QuizForge</span>
        </button>
        <div className="header-actions">
          {health && (
            <span
              className={`badge-mode ${live ? 'live' : 'demo'}`}
              title={live ? `Using ${health.model}` : 'No ANTHROPIC_API_KEY found: using the built-in question bank and offline cloze engine'}
            >
              <span className="dot" aria-hidden="true" />
              {live ? 'Live · Claude' : 'Demo mode'}
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={20} />
          </button>
        </div>
      </div>
    </header>
  );
}
