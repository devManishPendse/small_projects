import { SparkIcon } from './Icons.jsx';

export default function EmptyState({ samples, onSample, loadingSamples }) {
  return (
    <div className="empty card">
      <div className="empty-icon"><SparkIcon width={28} height={28} /></div>
      <h2>See what your code really does</h2>
      <p>Paste a snippet on the left, or try an example. You get a one-line summary, a step-by-step walkthrough linked to line numbers, complexity, bug hints and a glossary.</p>
      <div className="chips" role="group" aria-label="Try an example">
        {loadingSamples && !samples.length ? [0, 1, 2, 3].map((i) => <span key={i} className="sk sk-chip" aria-hidden="true" />) : null}
        {samples.map((s) => (
          <button key={s.id} type="button" className="chip" onClick={() => onSample(s)}>{s.title}</button>
        ))}
      </div>
      <ul className="empty-points">
        <li><strong>Pick a level</strong> from ELI5 to Expert</li>
        <li><strong>Click a step</strong> to highlight its lines</li>
        <li><strong>Copy as Markdown</strong> for docs and PRs</li>
      </ul>
    </div>
  );
}
