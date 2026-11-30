export default function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      <span className="empty__icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <h2 className="empty__title">{title}</h2>
      <p className="empty__text">{children}</p>
      {action}
    </div>
  );
}
