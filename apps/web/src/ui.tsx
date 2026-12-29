import { friendly } from "./api";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
export const paths: Record<string, string> = {
  search: "M21 21l-5.2-5.2 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
  moon: "M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11",
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10 M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  work: "M3 3h18v18H3z M7 12l3.3 3.4L17 8",
  projects: "M2 6h7l2 3h11v12H2z M3 6V4h6l2 2h8v3",
  calendar: "M3 5h18v16H3z M3 10h18 M7 3v5m10-5v5",
  employees:
    "M8.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M2 21v-3a6.5 6.5 0 0 1 13 0v3 M16 4a3.5 3.5 0 0 1 0 6.5 M17 14a5 5 0 0 1 5 5v2",
  agents:
    "M12 2l10 5.5v10L12 23 2 17.5v-10z M2 7.5l10 5 10-5M12 13v10 M7 10l10 10",
  departments: "M2 7l10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5",
  settings:
    "M9 3l1-2h4l1 2 2 .8 2-.2 2 3-1 2 .4 2.2 1.6 1.6-1 3.6-2 .7-1.5 1.7-.2 2.3-3.6 1-1.8-1.4-2.1-.2-2.1 1-3-2 .2-2.2L3 16l-2-1V11l2-1 .8-2-.2-2 3-2 2 .2z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
  chevron: "M4 9l8 8 8-8",
  back: "M15 4l-8 8 8 8",
  plus: "M12 3v18 M3 12h18",
  up: "M12 21V3 M4 11l8-8 8 8",
  send: "M2 10L22 2l-5 20-5-8-10-4zM12 14L22 2",
  arrow: "M2 12h19m-7-7 7 7-7 7",
  menu: "M2 5h20M2 12h20M2 19h20",
  compose: "M13 3H3v18h18V11 M10 14l1-4L20 1l3 3-9 9z",
  filter: "M2 4h20l-8 9v8l-4-2v-6z",
  bird: "M1 5l11 2 4-5 4-1 3 2-4 1-1 9-8 4-4 6 1-8z M7 15l6-6 5 4 M1 5l11 9 M16 2l3 2",
  x: "M5 5l14 14M19 5L5 19",
  check: "M3 12l6 6L21 6",
  attach: "M8 12l8-8a4 4 0 0 1 6 6L11 21a6 6 0 0 1-8-8L14 2",
  logout: "M10 3H3v18h7 M8 12h14l-5-5M22 12l-5 5",
};
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Logo() {
  return (
    <span className="brand">
      <svg viewBox="0 0 56 29" aria-hidden="true">
        <path
          fill="currentColor"
          d="M0 26 15 3h10L10 26zm17 0L32 3h10L27 26zm17 0L49 3h7L44 26z"
        />
      </svg>
      Orchestra
    </span>
  );
}
export function IconBtn({
  label,
  name,
  onClick,
  kind = "",
  disabled = false,
}: {
  label: string;
  name: string;
  onClick: () => void;
  kind?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={"iconBtn " + kind}
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={name} />
    </button>
  );
}
export function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    heading = useId();
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => {
      d?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      className={wide ? "wide" : ""}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <div className="dialogHead">
        <h2 id={heading}>{title}</h2>
        <IconBtn label="Close dialog" name="x" onClick={close} />
      </div>
      {children}
    </dialog>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="notice">
      {children}
    </p>
  );
}
export function Form({
  children,
  onSave,
  save = "Save",
  onClose,
}: {
  children: ReactNode;
  onSave: (data: FormData) => Promise<void>;
  save?: string;
  onClose?: () => void;
}) {
  const [busy, B] = useState(false),
    [err, E] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    B(true);
    E("");
    try {
      await onSave(data);
      onClose?.();
    } catch (x) {
      E(friendly(x));
    } finally {
      B(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      {children}
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      <div className="formActions">
        {onClose && (
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        )}
        <button className="primary" disabled={busy} type="submit">
          {busy ? "Saving…" : save}
        </button>
      </div>
    </form>
  );
}
export function Avatar({
  name,
  src,
  agent = false,
}: {
  name: string;
  src?: string;
  agent?: boolean;
}) {
  return agent ? (
    <span className="avatar bird">
      <Icon name="bird" size={36} />
    </span>
  ) : src &&
    ((src.startsWith("/") && !src.startsWith("//")) ||
      src.startsWith("data:image/svg+xml,")) ? (
    <img className="avatar" src={src} alt="" />
  ) : (
    <span aria-hidden="true" className="avatar initials">
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((x) => x[0])
        .join("")}
    </span>
  );
}
