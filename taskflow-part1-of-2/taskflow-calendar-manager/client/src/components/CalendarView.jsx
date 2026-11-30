import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Repeat, X } from 'lucide-react';
import { DAY_KEY, firstWeekday, monthGridDays, todayKey, weekdayLabels } from '../lib/dates.js';
import { HEAT_LABELS, NO_TASKS, formatDayShort, indexByDay, monthKeyOf, monthsInRange } from '../lib/calendar.js';
import { matchesQuery } from '../lib/taskMeta.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import ErrorBanner from './ui/ErrorBanner.jsx';
import Segmented from './ui/Segmented.jsx';
import DayCell from './DayCell.jsx';
import YearView from './YearView.jsx';

const MODES = [
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

const LEGEND = [
  { tone: 'high', label: 'High' },
  { tone: 'medium', label: 'Medium' },
  { tone: 'low', label: 'Low' },
  { tone: 'event', label: 'Calendar event' },
];

export default function CalendarView({ tasks, limits, query, onQuery, error, onRetry, onCreate, onOpenTask }) {
  const months = useMemo(() => monthsInRange(limits.viewMinDate, limits.viewMaxDate), [limits.viewMinDate, limits.viewMaxDate]);
  const monthKeys = useMemo(() => months.map((m) => m.toFormat('yyyy-MM')), [months]);
  const today = todayKey();
  const todayMonthKey = monthKeyOf(today);

  const [mode, setMode] = useState('month');
  const [monthKey, setMonthKey] = useState(todayMonthKey);
  const [moreDay, setMoreDay] = useState(null);
  const compact = useMediaQuery('(max-width: 640px)');
  const titleRef = useRef(null);
  const refocusTitle = useRef(false);

  // The month can fall out of range (window moves overnight, or today's month is not loaded): clamp it.
  const found = monthKeys.indexOf(monthKey);
  const index = found >= 0 ? found : Math.max(0, monthKeys.indexOf(todayMonthKey));
  const month = months[index];
  const first = firstWeekday();

  // One pass over the tasks per data/search change; every cell then does a Map lookup.
  const byDay = useMemo(
    () => indexByDay(tasks.filter((t) => matchesQuery(t, query)), limits.viewMinDate, limits.viewMaxDate),
    [tasks, query, limits.viewMinDate, limits.viewMaxDate],
  );
  const days = useMemo(() => monthGridDays(month, first), [month, first]);

  const maxDateText = formatDayShort(limits.maxDate);
  const futureHint = `You can schedule up to 1 month ahead - until ${maxDateText}`;
  const pastHint = `Past days cannot be scheduled. ${futureHint}`;
  const accessFor = (key) => {
    if (key < limits.viewMinDate || key > limits.viewMaxDate) return 'unavailable';
    return key >= limits.minDate && key <= limits.maxDate ? 'open' : 'viewonly';
  };

  const goTo = (nextKey) => {
    setMoreDay(null);
    setMonthKey(nextKey);
  };
  const changeMode = (next) => {
    setMoreDay(null);
    setMode(next);
  };
  const pickMonth = (key) => {
    refocusTitle.current = true;
    goTo(key);
    setMode('month');
  };
  const pickDay = (key, count) => {
    pickMonth(monthKeyOf(key));
    if (count > 0) setMoreDay(key);
  };

  // Switching views from a year-view button unmounts that button; hand focus to the new heading.
  useEffect(() => {
    if (!refocusTitle.current) return;
    refocusTitle.current = false;
    titleRef.current?.focus();
  }, [mode, monthKey]);

  const toggleMore = useCallback((key) => setMoreDay(key), []);

  const yearRange = `${months[0].toFormat('LLL yyyy')} - ${months[months.length - 1].toFormat('LLL yyyy')}`;
  const title = month.toFormat('LLLL yyyy');

  return (
    <div className="view view--calendar">
      {error && <ErrorBanner message={error.message} onRetry={onRetry} />}
      <div className="cal-toolbar">
        <h2 className="cal-toolbar__month" ref={titleRef} tabIndex={-1} aria-live="polite">
          {mode === 'month' ? title : 'Year overview'}
          {mode === 'year' && <span className="cal-toolbar__range">{yearRange}</span>}
        </h2>
        <div className="cal-toolbar__controls">
          <Segmented label="Calendar view" options={MODES} value={mode} onChange={changeMode} />
          {mode === 'month' && (
            <div className="cal-toolbar__nav">
              <button type="button" className="btn btn--secondary" onClick={() => goTo(todayMonthKey)} disabled={monthKeys[index] === todayMonthKey}>
                Today
              </button>
              <button type="button" className="icon-btn icon-btn--bordered" onClick={() => goTo(monthKeys[index - 1])} disabled={index === 0} aria-label="Previous month">
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn icon-btn--bordered" onClick={() => goTo(monthKeys[index + 1])} disabled={index === months.length - 1} aria-label="Next month">
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {query.trim() && (
        <div className="cal-filter" role="status">
          <span className="cal-filter__text">Filtered by &ldquo;{query.trim()}&rdquo;</span>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => onQuery('')}>
            <X size={14} aria-hidden="true" /> Clear
          </button>
        </div>
      )}

      {mode === 'month' ? (
        <div className="cal" role="group" aria-label={`${title} calendar`}>
          <div className="cal__weekdays" aria-hidden="true">
            {weekdayLabels(first).map((name) => (
              <span key={name} className="cal__weekday">{name}</span>
            ))}
          </div>
          <div className="cal__grid">
            {days.map((day, i) => {
              const key = day.toFormat(DAY_KEY);
              return (
                <DayCell
                  key={key}
                  day={day}
                  column={i % 7}
                  tasks={byDay.get(key) ?? NO_TASKS}
                  inMonth={day.month === month.month}
                  today={key === today}
                  access={accessFor(key)}
                  createHint={key < limits.minDate ? pastHint : futureHint}
                  maxChips={compact ? 0 : 3}
                  moreOpen={moreDay === key}
                  onToggleMore={toggleMore}
                  onCreate={onCreate}
                  onOpenTask={onOpenTask}
                />
              );
            })}
          </div>
        </div>
      ) : (
        <YearView months={months} byDay={byDay} limits={limits} today={today} onPickDay={pickDay} onPickMonth={pickMonth} />
      )}

      {mode === 'month' ? (
        <>
          <ul className="cal-legend" aria-label="Legend">
            {LEGEND.map(({ tone, label }) => (
              <li key={tone}><span className={`cal-legend__dot cal-legend__dot--${tone}`} aria-hidden="true" />{label}</li>
            ))}
            <li><Repeat size={12} strokeWidth={2.5} aria-hidden="true" />Repeating</li>
            <li><span className="cal-legend__swatch" aria-hidden="true" />Open for scheduling</li>
            <li><span className="cal-legend__swatch cal-legend__swatch--viewonly" aria-hidden="true" />View only</li>
          </ul>
          <p className="cal-legend__note">{futureHint}. Earlier and later days are view-only.</p>
        </>
      ) : (
        <>
          <ul className="cal-legend" aria-label="Legend">
            {HEAT_LABELS.map((label, level) => (
              <li key={label}><span className={`cal-legend__swatch year-day--heat-${level}`} aria-hidden="true" />{label}</li>
            ))}
            <li><span className="cal-legend__swatch cal-legend__swatch--today" aria-hidden="true" />Today</li>
          </ul>
          <p className="cal-legend__note">Select a day or month to open it. {futureHint}.</p>
        </>
      )}
    </div>
  );
}
