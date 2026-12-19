import { Mail, Inbox, X, CheckCircle2, LoaderCircle } from "lucide-react";
import { useUI } from "../store/ui";
export function Logo() {
  return (
    <div className="brand">
      <div className="brand-icon">
        <Mail size={23} />
      </div>
      <span>
        postbox<span className="brand-dot">.</span>
      </span>
    </div>
  );
}
export function IconButton({
  icon: Icon,
  label,
  onClick,
  active = false,
  disabled = false,
  ...props
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={"icon-button " + (active ? "active" : "")}
      {...props}
    >
      <Icon size={19} />
    </button>
  );
}
export function Empty({
  title = "Nothing here yet",
  text = "Messages will appear here.",
  icon: Icon = Inbox,
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={34} strokeWidth={1.5} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
export function Loading() {
  return (
    <div className="skeleton-wrap">
      {Array.from({ length: 6 }, (_, i) => (
        <div className="skeleton" key={i}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
export function Spinner() {
  return <LoaderCircle className="animate-spin" size={17} />;
}
export function Toasts() {
  const toasts = useUI((s) => s.toasts),
    dismiss = useUI((s) => s.dismiss);
  return (
    <div className="toast-stack" role="status">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <CheckCircle2 size={18} />
          <span>{t.message}</span>
          {t.action && (
            <button
              onClick={() => {
                dismiss(t.id);
                t.action.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          <IconButton icon={X} label="Dismiss" onClick={() => dismiss(t.id)} />
        </div>
      ))}
    </div>
  );
}
