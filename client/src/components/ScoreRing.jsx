import React, { useEffect, useState } from 'react';

export default function ScoreRing({ percent, correct, total }) {
  const size = 168, stroke = 14, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(percent));
    return () => cancelAnimationFrame(id);
  }, [percent]);
  const tone = percent >= 80 ? 'good' : percent >= 50 ? 'ok' : 'low';
  return (
    <div className={`score-ring ${tone}`} role="img" aria-label={`Score: ${correct} out of ${total}, ${percent} percent`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-label" aria-hidden="true">
        <strong>{percent}%</strong>
        <span>{correct} / {total}</span>
      </div>
    </div>
  );
}
