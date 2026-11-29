import { memo, useMemo } from 'react';
import { DAY_KEY, firstWeekday, monthGridDays, weekdayLabels } from '../lib/dates.js';
import { heatLevel } from '../lib/calendar.js';

/** One mini month: a labelled group with a heat-coloured button per day. */
const MiniMonth = memo(function MiniMonth({ month, first, byDay, viewMin, viewMax, today, onPickDay, onPickMonth }) {
  const days = useMemo(() => monthGridDays(month, first), [month, first]);
  const title = month.toFormat('LLLL yyyy');
  const headingId = `year-${month.toFormat('yyyy-MM')}`;
  const letters = useMemo(() => weekdayLabels(first).map((name) => name.slice(0, 1)), [first]);

  return (
    <section className="year-month" role="group" aria-labelledby={headingId}>
      <h3 className="year-month__title" id={headingId}>
        <button type="button" className="year-month__link" onClick={() => onPickMonth(month.toFormat('yyyy-MM'))} aria-label={`Open ${title}`}>
          {month.toFormat('LLLL')} <span className="year-month__year">{month.toFormat('yyyy')}</span>
        </button>
      </h3>
      <div className="year-month__grid">
        {letters.map((letter, i) => (
          <span key={i} className="year-month__weekday" aria-hidden="true">{letter}</span>
        ))}
        {days.map((day) => {
          if (day.month !== month.month) return <span key={day.toFormat(DAY_KEY)} className="year-day year-day--blank" aria-hidden="true" />;
          const key = day.toFormat(DAY_KEY);
          if (key < viewMin || key > viewMax) {
            return <span key={key} className="year-day year-day--off" aria-hidden="true">{day.day}</span>;
          }
          const count = byDay.get(key)?.length ?? 0;
          const isToday = key === today;
          return (
            <button
              key={key}
              type="button"
              className={`year-day year-day--heat-${heatLevel(count)}${isToday ? ' is-today' : ''}`}
              onClick={() => onPickDay(key, count)}
              aria-label={`${day.toFormat('ccc d LLL yyyy')}, ${count} ${count === 1 ? 'item' : 'items'}${isToday ? ', today' : ''}`}
              title={`${day.toFormat('ccc d LLL')}: ${count} ${count === 1 ? 'item' : 'items'}`}
            >
              {day.day}
            </button>
          );
        })}
      </div>
    </section>
  );
});

export default function YearView({ months, byDay, limits, today, onPickDay, onPickMonth }) {
  const first = firstWeekday();
  return (
    <div className="year" role="group" aria-label="Year overview">
      {months.map((month) => (
        <MiniMonth
          key={month.toFormat('yyyy-MM')}
          month={month}
          first={first}
          byDay={byDay}
          viewMin={limits.viewMinDate}
          viewMax={limits.viewMaxDate}
          today={today}
          onPickDay={onPickDay}
          onPickMonth={onPickMonth}
        />
      ))}
    </div>
  );
}
