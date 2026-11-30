import React from 'react';
import { IconGithub, IconMoon, IconRefresh, IconSun, Logo } from './Icons.jsx';

export default function Header({ health, theme, onToggleTheme, onReset, inReview }) {
  const live = health?.mode === 'claude';
  return (
    <header className="app-header">
      <div className="header-inner">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); onReset(); }} aria-label="PRPilot - start a new review">
          <Logo size={30} />
          <span className="brand-text">
            <span className="brand-name">PRPilot</span>
            <span className="brand-tag">AI pull request reviewer</span>
          </span>
        </a>

        <div className="header-actions">
          {health && (
            <>
              <span
                className={`badge badge-mode ${live ? 'is-live' : 'is-demo'}`}
                title={live ? `Reviews are written by ${health.model}` : 'No ANTHROPIC_API_KEY set: an offline heuristic reviewer is used'}
              >
                <span className="dot" aria-hidden="true" />
                {live ? 'Live · Claude' : 'Demo mode'}
              </span>
              <span
                className={`badge badge-gh ${health.githubToken ? 'is-on' : ''}`}
                title={health.githubToken ? 'GITHUB_TOKEN configured: private repos and posting are available' : 'No GITHUB_TOKEN: public repos only (60 requests/hour), posting disabled'}
              >
                <IconGithub size={13} />
                {health.githubToken ? 'Token set' : 'No token'}
              </span>
            </>
          )}
          {inReview && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onReset} aria-label="New review">
              <IconRefresh size={14} /> <span className="btn-label">New review</span>
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </div>
    </header>
  );
}
