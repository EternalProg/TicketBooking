import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import { Link } from "react-router-dom";

type ButtonVariant = "primary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
}

const buttonStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-gold-500 text-charcoal-950 hover:bg-gold-400 focus-visible:ring-gold-300 disabled:hover:bg-gold-500",
  ghost:
    "bg-transparent text-ivory-100 border border-charcoal-600 hover:border-gold-500 hover:text-gold-300 focus-visible:ring-gold-500",
  danger:
    "bg-transparent text-red-400 border border-red-900 hover:border-red-500 hover:text-red-300 focus-visible:ring-red-500",
};

export function Button({
  variant = "primary",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal-950 disabled:cursor-not-allowed disabled:opacity-60 ${buttonStyles[variant]} ${className}`}
      disabled={disabled ?? loading}
      {...rest}
    >
      {loading ? (
        <>
          <Spinner size="sm" />
          <span>Зачекайте…</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function Card({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border border-charcoal-700 bg-charcoal-900 p-6 shadow-lg ${className}`}
    >
      {title ? (
        <h2 className="mb-4 font-display text-xl text-ivory-100">{title}</h2>
      ) : null}
      {children}
    </section>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Input({ label, error, hint, id, ...rest }: InputProps) {
  const inputId = id ?? rest.name;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ivory-300">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`rounded-md border bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 placeholder:text-ivory-500 focus:outline-none focus:ring-2 ${
          error
            ? "border-red-700 focus:border-red-500 focus:ring-red-900"
            : "border-charcoal-600 focus:border-gold-500 focus:ring-gold-700"
        }`}
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ivory-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function Alert({
  tone,
  children,
}: {
  tone: "error" | "info";
  children: ReactNode;
}) {
  const styles =
    tone === "error"
      ? "border-red-800 bg-red-950/60 text-red-200"
      : "border-charcoal-600 bg-charcoal-800 text-ivory-300";
  return (
    <div role="alert" className={`rounded-md border px-4 py-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

export function Spinner({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-10 w-10" : "h-6 w-6";
  return (
    <span
      role="status"
      aria-label="Завантаження"
      className={`inline-block animate-spin rounded-full border-2 border-charcoal-600 border-t-gold-400 ${dims}`}
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-charcoal-600 bg-charcoal-900 px-6 py-12 text-center">
      <p className="font-display text-lg text-ivory-100">{title}</p>
      {description ? <p className="text-sm text-ivory-500">{description}</p> : null}
      {action}
    </div>
  );
}

export function GoldLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-gold-400 underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Select({ label, error, hint, id, children, ...rest }: SelectProps) {
  const selectId = id ?? rest.name;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className="text-sm font-medium text-ivory-300">
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-error` : undefined}
        className={`rounded-md border bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 focus:outline-none focus:ring-2 ${
          error
            ? "border-red-700 focus:border-red-500 focus:ring-red-900"
            : "border-charcoal-600 focus:border-gold-500 focus:ring-gold-700"
        }`}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p id={`${selectId}-error`} role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ivory-500">{hint}</p>
      ) : null}
    </div>
  );
}

type BadgeTone = "muted" | "gold" | "success" | "danger";

const badgeStyles: Record<BadgeTone, string> = {
  muted: "border-charcoal-600 bg-charcoal-800 text-ivory-300",
  gold: "border-gold-700 bg-gold-500/10 text-gold-300",
  success: "border-emerald-800 bg-emerald-950/60 text-emerald-200",
  danger: "border-red-800 bg-red-950/60 text-red-200",
};

export function Badge({
  tone = "muted",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeStyles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-charcoal-700 ${className}`}
    />
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Сторінки подій" className="flex items-center justify-center gap-3">
      <Button
        type="button"
        variant="ghost"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        Назад
      </Button>
      <p className="text-sm text-ivory-300" aria-live="polite">
        Сторінка {page} з {totalPages}
      </p>
      <Button
        type="button"
        variant="ghost"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        Далі
      </Button>
    </nav>
  );
}
