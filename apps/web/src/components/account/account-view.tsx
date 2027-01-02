"use client";

import { Mail, MonitorSmartphone, ShieldCheck, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { TwoFactorCard } from "@/components/account/two-factor-card";
import { AccountLinks } from "@/components/account/account-links";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { endSession, listSessions, type SessionSummary } from "@/lib/auth-api";
import { describeDevice } from "@/lib/device";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

const roleLabels: Record<string, string> = {
  CUSTOMER: "Customer",
  RESTAURANT_OWNER: "Restaurant owner",
  HOME_CHEF: "Home visit chef",
  ADMIN: "Administrator",
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(iso: string) {
  return dateFormat.format(new Date(iso));
}

type SessionsResult =
  | { kind: "ok"; sessions: SessionSummary[] }
  | { kind: "unauthorized" }
  | { kind: "error"; message: string };

// Fetches the logged-in devices. It only fetches. It never sets state.
async function fetchSessions(): Promise<SessionsResult> {
  try {
    const { sessions } = await listSessions();
    return { kind: "ok", sessions };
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

export function AccountView() {
  const { status, user, refresh } = useAuth();
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);

  // Logged-out visitors are sent to Log in. This is only a convenience.
  // The API is what actually refuses to give data to anyone who is not logged in.
  useEffect(() => {
    if (status === "anonymous") router.replace("/login");
  }, [status, router]);

  const applyResult = useCallback(
    (result: SessionsResult) => {
      if (result.kind === "ok") {
        setSessions(result.sessions);
        setError(null);
      } else if (result.kind === "unauthorized") {
        // The session ended somewhere else. Update the header and the redirect follows.
        void refresh();
      } else {
        setError(result.message);
      }
    },
    [refresh],
  );

  // Loads the devices once we know the visitor is logged in.
  // State is set inside the callback, after the answer arrives.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    void fetchSessions().then((result) => {
      if (!cancelled) applyResult(result);
    });
    return () => {
      cancelled = true;
    };
  }, [status, applyResult]);

  async function onEnd(id: string) {
    setEndingId(id);
    try {
      await endSession(id);
      applyResult(await fetchSessions());
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : GENERIC_MESSAGE);
    } finally {
      setEndingId(null);
    }
  }

  if (status !== "authenticated" || !user) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading your account...
      </p>
    );
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[2fr_3fr]">
      <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Your details</h2>
        <dl className="mt-5 space-y-5">
          <div className="flex gap-3">
            <User aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Name</dt>
              <dd className="break-words font-medium">{user.firstName} {user.lastName}</dd>
            </div>
          </div>
          <div className="flex gap-3">
            <Mail aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd className="break-words font-medium">{user.email}</dd>
            </div>
          </div>
          <div className="flex gap-3">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Account type</dt>
              <dd className="break-words font-medium">{user.roles.map((role) => roleLabels[role] ?? role).join(", ")}</dd>
            </div>
          </div>
        </dl>
      </section>
      <AccountLinks />
      <TwoFactorCard />
      </div>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="flex items-center gap-3 text-xl font-semibold">
          <MonitorSmartphone aria-hidden="true" className="size-5 shrink-0" />
          Where you are logged in
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          If you do not recognise a device, end its session. To end the session on
          this device, use Log out in the menu.
        </p>

        {error ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            {error}
          </div>
        ) : null}

        {sessions === null && !error ? (
          <p role="status" className="mt-4 text-muted-foreground">
            Loading your devices...
          </p>
        ) : null}

        {sessions ? (
          <ul className="mt-4 divide-y divide-border">
            {sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div>
                  <p className="font-semibold">
                    {describeDevice(session.userAgent)}
                    {session.current ? (
                      <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                        This device
                      </span>
                    ) : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    IP address {session.ipAddress ?? "unknown"} · Last active{" "}
                    {formatDate(session.lastUsedAt)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Logged in {formatDate(session.createdAt)}
                  </p>
                </div>
                {session.current ? null : (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-full px-5 text-sm"
                    disabled={endingId === session.id}
                    onClick={() => onEnd(session.id)}
                  >
                    {endingId === session.id ? "Ending..." : "End session"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}