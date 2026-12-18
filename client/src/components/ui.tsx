import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const buttonStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white shadow-control hover:bg-accent-strong focus-visible:outline-accent disabled:bg-accent/35 disabled:shadow-none",
  secondary:
    "bg-surface text-ink border border-border shadow-control hover:border-border-strong hover:bg-surface-sunken focus-visible:outline-accent disabled:text-ink-faint disabled:bg-surface-sunken disabled:shadow-none",
  danger:
    "bg-danger text-white shadow-control hover:bg-danger-strong focus-visible:outline-danger disabled:bg-danger/35 disabled:shadow-none",
  ghost:
    "text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-accent disabled:text-ink-faint disabled:hover:bg-transparent",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-control px-3.5 py-2 text-sm font-medium tracking-[-0.01em] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

const fieldClass =
  "block w-full rounded-control border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint shadow-control transition-shadow duration-150 focus:border-accent focus:outline-none focus:shadow-focus disabled:bg-surface-sunken disabled:text-ink-faint";

export function Input({
  className = "",
  type,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const fileClass =
    type === "file"
      ? "cursor-pointer text-ink-muted file:mr-3 file:rounded-sm file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-accent-strong hover:file:bg-accent/15"
      : "";
  return (
    <input
      type={type}
      className={`${fieldClass} ${fileClass} ${className}`}
      {...props}
    />
  );
}

export function Select({
  className = "",
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        className={`${fieldClass} appearance-none pr-9 ${className}`}
        {...props}
      >
        {children}
      </select>
      <svg
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
      </svg>
    </div>
  );
}

export function Textarea({
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea className={`${fieldClass} resize-none ${className}`} {...props} />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-ink-muted">
        {label}
      </span>
      {children}
      {hint && !error && (
        <span className="mt-1.5 block text-xs text-ink-faint">{hint}</span>
      )}
      {error && (
        <span className="mt-1.5 block text-xs text-danger">{error}</span>
      )}
    </label>
  );
}

export function Card({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-card border border-border bg-surface shadow-card ${className}`}
    >
      {children}
    </div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center py-12 ${className}`}>
      <div className="relative h-8 w-8">
        <div className="absolute inset-0 rounded-full border-[3px] border-border" />
        <div className="absolute inset-0 animate-spin rounded-full border-[3px] border-accent border-t-transparent" />
      </div>
    </div>
  );
}

export function PageSpinner() {
  return (
    <div className="flex h-full min-h-[60vh] items-center justify-center">
      <Spinner />
    </div>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border-strong bg-surface-sunken px-6 py-14 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-ink-faint">
        <svg
          className="h-4.5 w-4.5"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 7.5 10 4l6 3.5M4 7.5v7L10 18m-6-3.5L10 18m0-10.5 6 3.5m-6-3.5V18m6-10.5v7L10 18"
          />
        </svg>
      </div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {message && (
        <p className="mt-1 max-w-sm text-sm text-ink-muted">{message}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const badgeColors: Record<string, string> = {
  PENDING: "bg-warning-soft text-warning-strong",
  SUBMITTED: "bg-warning-soft text-warning-strong",
  DRAFT: "bg-surface-sunken text-ink-muted",
  APPROVED: "bg-success-soft text-success-strong",
  REJECTED: "bg-danger-soft text-danger-strong",
  PAID: "bg-info-soft text-info-strong",
  SKIPPED: "bg-surface-sunken text-ink-faint",
  MATERIAL: "bg-accent-soft text-accent-strong",
  SERVICE: "bg-info-soft text-info-strong",
  TRAVEL: "bg-warning-soft text-warning-strong",
  MISC: "bg-surface-sunken text-ink-muted",
};

const dotColors: Record<string, string> = {
  PENDING: "bg-warning",
  SUBMITTED: "bg-warning",
  DRAFT: "bg-ink-faint",
  APPROVED: "bg-success",
  REJECTED: "bg-danger",
  PAID: "bg-info",
  SKIPPED: "bg-ink-faint",
  MATERIAL: "bg-accent",
  SERVICE: "bg-info",
  TRAVEL: "bg-warning",
  MISC: "bg-ink-faint",
};

export function Badge({
  value,
  className = "",
}: {
  value: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-1 text-xs font-medium ${badgeColors[value] ?? "bg-surface-sunken text-ink-muted"} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColors[value] ?? "bg-ink-faint"}`}
      />
      {value.replace(/_/g, " ")}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge value={status} />;
}

export function TypeBadge({ type }: { type: string }) {
  return <Badge value={type} />;
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-card border border-border bg-surface p-6 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1 text-ink-faint transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-control border border-danger/15 bg-danger-soft px-3.5 py-2.5 text-sm text-danger-strong">
      <svg
        className="mt-0.5 h-4 w-4 shrink-0"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <circle cx="10" cy="10" r="7.25" />
        <path strokeLinecap="round" d="M10 6.5v4M10 13.25h.01" />
      </svg>
      <span>{message}</span>
    </div>
  );
}

export function WarningBanner({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-control border border-warning/20 bg-warning-soft px-3.5 py-2.5 text-sm text-warning-strong">
      <svg
        className="mt-0.5 h-4 w-4 shrink-0"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M10 3.5 2.5 16.5h15L10 3.5Z"
        />
        <path strokeLinecap="round" d="M10 8.5v3M10 14h.01" />
      </svg>
      <span>{message}</span>
    </div>
  );
}
