"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

type Period = { weekday: number; opensAtMinute: number; closesAtMinute: number };
type Day = { open: boolean; from: string; to: string };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const toText = (minute: number) =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const toMinute = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));

export function OpeningHoursEditor() {
  const [days, setDays] = useState<Day[] | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ periods: Period[] }>("/me/restaurant/opening-hours").then(
      ({ periods }) =>
        setDays(
          DAYS.map((_, index) => {
            const period = periods.find((p) => p.weekday === index + 1);
            return period
              ? { open: true, from: toText(period.opensAtMinute), to: toText(period.closesAtMinute) }
              : { open: false, from: "09:00", to: "21:00" };
          }),
        ),
      (error: Error) => setMessage(error.message),
    );
  }, []);

  if (!days) return <p role="status">{message || "Loading…"}</p>;

  const change = (index: number, patch: Partial<Day>) => {
    setDays(days.map((day, i) => (i === index ? { ...day, ...patch } : day)));
    setMessage("");
  };

  async function save() {
    if (!days) return;
    setBusy(true);
    setMessage("");
    try {
      const periods = days.flatMap((day, index) =>
        day.open
          ? [{
              weekday: index + 1,
              opensAtMinute: toMinute(day.from),
              // A closing time of 00:00 means midnight at the end of the day.
              closesAtMinute: toMinute(day.to) || 1440,
            }]
          : [],
      );
      await apiRequest("/me/restaurant/opening-hours", { method: "PUT", body: { periods } });
      setMessage("Opening hours saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-6">
      {days.map((day, index) => (
        <div key={DAYS[index]} className="flex flex-wrap items-center gap-3 py-2">
          <label className="w-32">
            <input
              type="checkbox"
              className="mr-2"
              checked={day.open}
              onChange={(e) => change(index, { open: e.target.checked })}
            />
            {DAYS[index]}
          </label>
          {day.open ? (
            <>
              <input type="time" aria-label={`${DAYS[index]} opens`} value={day.from}
                onChange={(e) => change(index, { from: e.target.value })}
                className="rounded-lg border border-border bg-background px-2 py-1" />
              <span>to</span>
              <input type="time" aria-label={`${DAYS[index]} closes`} value={day.to}
                onChange={(e) => change(index, { to: e.target.value })}
                className="rounded-lg border border-border bg-background px-2 py-1" />
            </>
          ) : (
            <span className="text-muted-foreground">Closed</span>
          )}
        </div>
      ))}
      <Button className="mt-4" disabled={busy} onClick={save}>
        {busy ? "Saving…" : "Save opening hours"}
      </Button>
      {message ? <p role="status" className="mt-3 text-sm">{message}</p> : null}
    </div>
  );
}
