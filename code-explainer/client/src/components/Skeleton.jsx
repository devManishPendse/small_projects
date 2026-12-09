export default function Skeleton() {
  return (
    <div className="skeleton-wrap" aria-hidden="true">
      <div className="card"><div className="sk sk-title" /><div className="sk sk-line" /><div className="sk sk-line short" /></div>
      <div className="card"><div className="sk sk-title" /><div className="sk sk-line" /><div className="sk sk-line" /><div className="sk sk-line short" /></div>
      <div className="card">
        <div className="sk sk-title" />
        {[0, 1, 2, 3].map((i) => (<div key={i} className="sk-step"><div className="sk sk-badge" /><div className="sk-col"><div className="sk sk-line" /><div className="sk sk-line short" /></div></div>))}
      </div>
    </div>
  );
}
