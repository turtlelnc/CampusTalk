import { tr } from "./i18n";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { valid, type Field, type Value } from "./protocol";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const trigger = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog aria-labelledby={id} ref={ref} onCancel={(event) => {
      event.preventDefault();
      close();
    }}>
      <header>
        <h2 id={id}>{title}</h2>
        <button aria-label={tr("关闭")} onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Input({
  field: f,
  value,
  onChange,
}: {
  field: Field;
  value: Value;
  onChange: (v: Value) => void;
}) {
  const bool = f.type === "boolean",
    num = ["integer", "number"].includes(f.type),
    dt = f.type === "datetime";
  const [initial] = useState(() =>
    dt && value && valid(f, value)
      ? new Date(String(value)).toISOString().slice(0, 19)
      : String(value ?? ""),
  );
  return (
    <label>
      {f.label}
      {dt ? " (UTC)" : ""}
      {f.required ? " *" : ""}
      {bool || f.type === "enum" ? (
        <select
          required={f.required}
          defaultValue={initial}
          onChange={(e) =>
            onChange(
              !e.target.value
                ? null
                : bool
                  ? e.target.value === "true"
                  : e.target.value,
            )
          }
        >
          <option value="">{tr("请选择")}</option>
          {(bool ? ["true", "false"] : (f.options ?? [])).map((o) => (
            <option key={o} value={o}>
              {bool ? (o === "true" ? tr("是") : tr("否")) : o}
            </option>
          ))}
        </select>
      ) : (
        <input
          required={f.required}
          defaultValue={initial}
          type={
            num
              ? "number"
              : dt
                ? "datetime-local"
                : f.type === "date"
                  ? "date"
                  : "text"
          }
          step={f.type === "integer" ? 1 : "any"}
          onChange={(e) => {
            const s = e.target.value;
            onChange(
              !s
                ? null
                : num
                  ? Number(s)
                  : dt
                    ? new Date(s + "Z").toISOString()
                    : s,
            );
          }}
        />
      )}
    </label>
  );
}
export function Fields({
  fields,
  initial,
  submit,
  label,
  busy,
}: {
  fields: Field[];
  initial: Record<string, Value>;
  submit: (args: Record<string, Value>) => void;
  label: string;
  busy: boolean;
}) {
  const [values, set] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(values);
      }}
    >
      {fields.map((f) => (
        <Input
          key={f.id}
          field={f}
          value={values[f.id] ?? null}
          onChange={(v) => set({ ...values, [f.id]: v })}
        />
      ))}
      <button
        className="primary"
        disabled={busy || !fields.every((f) => valid(f, values[f.id] ?? null))}
      >
        {label}
      </button>
    </form>
  );
}
