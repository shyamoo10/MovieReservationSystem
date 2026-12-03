export default function StatusMessage({
  tone = 'error',
  title,
  children,
  actionLabel,
  onAction,
}) {
  return (
    <div className={`status-message status-message--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <p className="status-message__title">{title}</p>
      {children ? <p className="status-message__text">{children}</p> : null}
      {actionLabel && onAction ? (
        <button type="button" className="button button--secondary" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
