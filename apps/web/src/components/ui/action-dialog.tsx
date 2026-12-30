"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

export type DialogField = {
  name: string;
  label: string;
  kind: "money" | "text";
  placeholder?: string;
  maxLength?: number; // text only; 300 unless the API allows more
};

export type DialogSpec = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  // What the closing button says, when "Cancel" would be confusing.
  dismissLabel?: string;
  fields?: DialogField[];
  // Lines showing who gets or gives what, worked out again as the person types.
  summary?: (values: Record<string, string>) => [label: string, amount: string][];
  // Throwing keeps the window open and shows the message inside it.
  onConfirm: (values: Record<string, string>) => Promise<void>;
};

const inputClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

// Built on the browser's own <dialog>, which keeps the keyboard inside the window and closes on Esc.
// Give it a new `key` each time it opens, so old typing and errors are cleared.
export function ActionDialog({ spec, onClose }: { spec: DialogSpec; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await spec.onConfirm(values);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const lines = spec.summary?.(values) ?? [];

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-foreground/50 backdrop:backdrop-blur-sm"
    >
      <form onSubmit={submit} className="space-y-4 p-6">
        <div className="space-y-1.5">
          <h2 id={titleId} className="text-xl font-semibold">{spec.title}</h2>
          <p className="text-sm text-muted-foreground">{spec.description}</p>
        </div>
        {spec.fields?.map((field, index) => (
          <label key={field.name} className="block space-y-1.5 text-sm font-medium">
            <span>{field.label}</span>
            {field.kind === "money" ? (
              <span className="relative block">
                <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">£</span>
                <input
                  autoFocus={index === 0}
                  required
                  inputMode="decimal"
                  pattern="\d+(\.\d{1,2})?"
                  title="Type pounds and pence, for example 5.00"
                  placeholder={field.placeholder}
                  className={`${inputClass} pl-7`}
                  value={values[field.name] ?? ""}
                  onChange={(e) => setValues({ ...values, [field.name]: e.target.value.trim() })}
                />
              </span>
            ) : (
              <textarea
                autoFocus={index === 0}
                required
                minLength={3}
                maxLength={field.maxLength ?? 300}
                rows={3}
                placeholder={field.placeholder}
                className={inputClass}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              />
            )}
          </label>
        ))}
        {lines.length > 0 ? (
          <dl aria-live="polite" className="divide-y divide-border rounded-xl bg-muted px-4 py-1 text-sm">
            {lines.map(([label, amount]) => (
              <div key={label} className="flex justify-between gap-4 py-2">
                <dt>{label}</dt>
                <dd className="font-semibold tabular-nums">{amount}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" size="lg" disabled={busy} onClick={onClose}>
            {spec.dismissLabel ?? "Cancel"}
          </Button>
          <Button type="submit" size="lg" variant={spec.destructive ? "destructive" : "default"} disabled={busy}>
            {busy ? "Working…" : spec.confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

// For screens with one window at a time: call open(), and render `dialog` anywhere on the page.
export function useActionDialog() {
  const [current, setCurrent] = useState<{ spec: DialogSpec; id: number } | null>(null);
  const open = (spec: DialogSpec) =>
    setCurrent((previous) => ({ spec, id: (previous?.id ?? 0) + 1 }));
  const dialog = current ? (
    <ActionDialog key={current.id} spec={current.spec} onClose={() => setCurrent(null)} />
  ) : null;
  return { open, dialog };
}
