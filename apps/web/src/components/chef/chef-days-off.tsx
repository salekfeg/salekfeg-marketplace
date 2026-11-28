"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  MAX_DAYS_AHEAD,
  MAX_DAYS_OFF,
  addDays,
  formatDayLabel,
  isRealDate,
  todayInLondon,
} from "@/lib/dates";
import { addDayOff, fetchMyDaysOff, removeDayOff } from "@/lib/days-off-api";
import type { ListingStatus } from "@/lib/restaurant-api";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

const inputClass =
  "mt-1 block rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";

// "today" is worked out when the list is loaded, in UK time, like the API.
type Loaded =
  | { kind: "ok"; dates: string[]; today: string }
  | { kind: "error"; message: string };

type LoadResult = Loaded | { kind: "unauthorized" };

// Fetches the chef's days off. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { dates } = await fetchMyDaysOff();
    return { kind: "ok", dates, today: todayInLondon() };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

export function ChefDaysOff({ status }: { status: ListingStatus }) {
  const { refresh } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [value, setValue] = useState("");

  // Same rule as the API: days off are locked while pending review or suspended.
  const locked = status === "PENDING_APPROVAL" || status === "SUSPENDED";

  // Loads the days off. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
        return;
      }
      setLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, refresh]);

  // Runs one change, shows the result, and reloads the list so the screen matches the server.
  async function run(
    work: () => Promise<void>,
    success?: string,
  ): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await work();
      if (success) setNotice(success);
      return true;
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        void refresh();
      } else {
        setError(caught instanceof ApiError ? caught.message : GENERIC_MESSAGE);
      }
      return false;
    } finally {
      setBusy(false);
      setReloadKey((current) => current + 1);
    }
  }

  async function onAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loaded?.kind !== "ok") return;

    setNotice(null);
    setError(null);

    // Quick checks for fast feedback. The API repeats them, and the API is the one that counts.
    if (value === "") {
      setError("Pick a day first.");
      return;
    }
    if (!isRealDate(value)) {
      setError("Enter a real date.");
      return;
    }
    if (value < loaded.today) {
      setError("You cannot block a day in the past.");
      return;
    }
    if (value > addDays(loaded.today, MAX_DAYS_AHEAD)) {
      setError("You can only block days up to a year ahead.");
      return;
    }
    if (loaded.dates.includes(value)) {
      setError("That day is already blocked.");
      return;
    }

    const ok = await run(async () => {
      await addDayOff(value);
    }, `Blocked ${formatDayLabel(value)}.`);
    if (ok) setValue("");
  }

  const ready = loaded?.kind === "ok" ? loaded : null;
  const atLimit = ready !== null && ready.dates.length >= MAX_DAYS_OFF;

  return (
    <section
      aria-labelledby="days-off-heading"
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
    >
      <div>
        <h2 id="days-off-heading" className="text-xl font-semibold">
          Days off
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Block specific days when you cannot take a booking, on top of your
          usual booking days. Customers will not be able to ask for these days.
        </p>
      </div>

      {locked ? (
        <p className="rounded-xl border border-border bg-muted p-3 text-sm">
          You cannot change your days off while your application is being
          reviewed or your profile is suspended.
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {loaded === null ? (
        <p role="status" className="text-muted-foreground">
          Loading your days off...
        </p>
      ) : loaded.kind === "error" ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {loaded.message}
        </div>
      ) : loaded.dates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          You have no upcoming days off.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {loaded.dates.map((date) => (
            <li
              key={date}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="font-medium">{formatDayLabel(date)}</span>
              {locked ? null : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Remove ${formatDayLabel(date)}`}
                  onClick={() =>
                    run(async () => {
                      await removeDayOff(date);
                    }, `Removed ${formatDayLabel(date)}.`)
                  }
                  className="h-9 rounded-full px-4 text-sm"
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {locked || ready === null ? null : (
        <form onSubmit={onAdd} noValidate className="space-y-3">
          <label className="block text-sm font-medium">
            Day you are not available
            <input
              type="date"
              value={value}
              min={ready.today}
              max={addDays(ready.today, MAX_DAYS_AHEAD)}
              disabled={busy || atLimit}
              onChange={(event) => setValue(event.target.value)}
              className={inputClass}
            />
          </label>
          <Button
            type="submit"
            variant="outline"
            disabled={busy || atLimit}
            className="h-10 rounded-full px-5 text-sm"
          >
            Add day off
          </Button>
          {atLimit ? (
            <p className="text-sm text-muted-foreground">
              You have reached the limit of {MAX_DAYS_OFF} upcoming days off.
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}