"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ReviewActions } from "@/components/admin/review-actions";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import {
  listAdminChefs,
  reviewChef,
  type AdminChef,
  type AdminChefList,
  type ReviewAction,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { weekdayLabel } from "@/lib/chef-form";
import type { ListingStatus } from "@/lib/restaurant-api";
import { withNext } from "@/lib/safe-redirect";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const PAGE_PATH = "/admin";

const tabs: Array<{ status: ListingStatus; label: string; empty: string }> = [
  {
    status: "PENDING_APPROVAL",
    label: "Waiting for review",
    empty: "No home visit chef applications are waiting for review.",
  },
  { status: "APPROVED", label: "Approved", empty: "No approved home visit chefs yet." },
  { status: "SUSPENDED", label: "Suspended", empty: "No suspended home visit chefs." },
  { status: "REJECTED", label: "Rejected", empty: "No rejected applications." },
];

const statusLabels: Record<ListingStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Waiting for review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SUSPENDED: "Suspended",
};

const doneText: Record<ReviewAction, string> = {
  approve: "approved. The profile is now public and the chef has home visit chef access.",
  reject: "rejected. The chef can see your reason.",
  suspend: "suspended. The profile is no longer public.",
  reinstate: "reinstated. The profile is public again.",
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(iso: string | null) {
  return iso ? dateFormat.format(new Date(iso)) : "Not yet";
}

type ListResult =
  | { kind: "ok"; data: AdminChefList }
  | { kind: "unauthorized" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

type StoredResult = Exclude<ListResult, { kind: "unauthorized" }>;

// Fetches one page of applications. It only fetches. It never sets state.
async function fetchList(
  status: ListingStatus,
  page: number,
): Promise<ListResult> {
  try {
    return { kind: "ok", data: await listAdminChefs({ status, page }) };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    if (caught instanceof ApiError && caught.status === 403) {
      return { kind: "forbidden" };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

function ChefCard({
  chef,
  busy,
  onAct,
}: {
  chef: AdminChef;
  busy: boolean;
  onAct: (action: ReviewAction, reason?: string) => Promise<void>;
}) {
  const days = (chef.availableWeekdays ?? []).map(weekdayLabel).join(", ");

  return (
    <li className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{chef.displayName}</h3>
          <p className="text-sm text-muted-foreground">
            Web address: /chefs/{chef.slug}
          </p>
        </div>
        <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold">
          {statusLabels[chef.status]}
        </span>
      </div>

      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Person</dt>
          <dd className="font-medium">
            {chef.user.firstName} {chef.user.lastName}
          </dd>
          <dd>{chef.user.email}</dd>
          {chef.user.phone ? <dd>{chef.user.phone}</dd> : null}
        </div>
        <div>
          <dt className="text-muted-foreground">Experience</dt>
          <dd>
            {chef.yearsOfExperience === null
              ? "Not given"
              : `${chef.yearsOfExperience} ${chef.yearsOfExperience === 1 ? "year" : "years"}`}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cuisines</dt>
          <dd>
            {chef.cuisines.length > 0 ? chef.cuisines.join(", ") : "None chosen"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Specialities</dt>
          <dd>
            {chef.specialities.length > 0
              ? chef.specialities.join(", ")
              : "None given"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Areas covered</dt>
          <dd>
            {chef.serviceAreas.length > 0
              ? chef.serviceAreas.join(", ")
              : "None given"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Booking days and notice</dt>
          <dd>{days || "None chosen"}</dd>
          <dd>{chef.minimumNoticeDays} days notice</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Bio</dt>
          <dd>{chef.bio ?? "None given"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Food safety declaration</dt>
          <dd>
            {chef.foodSafetyDeclaredAt
              ? `Ticked on ${formatDate(chef.foodSafetyDeclaredAt)}`
              : "Not ticked"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Submitted</dt>
          <dd>{formatDate(chef.submittedAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last reviewed</dt>
          <dd>{formatDate(chef.reviewedAt)}</dd>
        </div>
      </dl>

      {chef.rejectionReason ? (
        <p className="mt-4 rounded-xl border border-secondary bg-secondary/15 p-3 text-sm">
          <span className="font-semibold">Reason the chef can see: </span>
          {chef.rejectionReason}
        </p>
      ) : null}

      <div className="mt-4">
        <ReviewActions
          kind="chef"
          name={chef.displayName}
          status={chef.status}
          busy={busy}
          onAct={onAct}
        />
      </div>
    </li>
  );
}

export function AdminChefs() {
  const { status, user, refresh } = useAuth();
  const router = useRouter();
  const [filter, setFilter] = useState<ListingStatus>("PENDING_APPROVAL");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    result: StoredResult;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // This only decides what to SHOW. The API is what refuses non-administrators.
  const isAdmin =
    status === "authenticated" && Boolean(user?.roles.includes("ADMIN"));

  // Logged-out visitors are sent to Log in, and come back here afterwards.
  useEffect(() => {
    if (status === "anonymous") router.replace(withNext("/login", PAGE_PATH));
  }, [status, router]);

  // The key changes whenever the tab, the page or the refresh counter does.
  // A result only counts if it was fetched for the current key.
  const key = `${filter}|${page}|${reloadKey}`;

  // Loads the list. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void fetchList(filter, page).then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
        return;
      }
      setLoaded({ key, result });
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, filter, page, key, refresh]);

  async function act(chef: AdminChef, action: ReviewAction, reason?: string) {
    setBusyId(chef.id);
    setNotice(null);
    setActionError(null);
    try {
      await reviewChef(chef.id, action, reason);
      setNotice(`${chef.displayName}: ${doneText[action]}`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        void refresh();
      } else {
        setActionError(
          caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
        );
      }
    } finally {
      setBusyId(null);
      // Reload either way, so the list always shows what the server says.
      setReloadKey((value) => value + 1);
    }
  }

  function chooseTab(next: ListingStatus) {
    setFilter(next);
    setPage(1);
    setNotice(null);
    setActionError(null);
  }

  if (status === "loading") {
    return (
      <p role="status" className="text-muted-foreground">
        Loading...
      </p>
    );
  }

  if (status === "anonymous") {
    return (
      <p role="status" className="text-muted-foreground">
        Taking you to the log in page...
      </p>
    );
  }

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">
          You do not have access to this page
        </h2>
        <p className="mt-2 text-muted-foreground">
          This area is for administrators only.
        </p>
        <Link
          href="/"
          className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          Back to the homepage
        </Link>
      </div>
    );
  }

  const current = loaded && loaded.key === key ? loaded.result : null;
  const tab = tabs.find((item) => item.status === filter);

  let content: React.ReactNode;
  if (current === null) {
    content = (
      <p role="status" className="text-muted-foreground">
        Loading applications...
      </p>
    );
  } else if (current.kind === "forbidden") {
    content = (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        You do not have permission to view this.
      </div>
    );
  } else if (current.kind === "error") {
    content = (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        {current.message}
      </div>
    );
  } else if (current.data.items.length === 0) {
    content =
      current.data.total > 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6">
          <p className="font-semibold">That page is empty.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => setPage(1)}
            className="mt-3 h-10 rounded-full px-5 text-sm"
          >
            Back to the first page
          </Button>
        </div>
      ) : (
        <p className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">
          {tab?.empty}
        </p>
      );
  } else {
    const { data } = current;
    const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
    content = (
      <>
        <p className="text-sm text-muted-foreground">
          {data.total} {data.total === 1 ? "application" : "applications"}
        </p>
        <ul className="space-y-4">
          {data.items.map((chef) => (
            <ChefCard
              key={chef.id}
              chef={chef}
              busy={busyId !== null}
              onAct={(action, reason) => act(chef, action, reason)}
            />
          ))}
        </ul>
        {totalPages > 1 ? (
          <nav
            aria-label="Pagination"
            className="flex items-center justify-between gap-4"
          >
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              className="h-11 rounded-full px-6"
            >
              Previous
            </Button>
            <p className="text-sm text-muted-foreground">
              Page {data.page} of {totalPages}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((value) => value + 1)}
              className="h-11 rounded-full px-6"
            >
              Next
            </Button>
          </nav>
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <Button
            key={item.status}
            type="button"
            variant={filter === item.status ? "default" : "outline"}
            aria-pressed={filter === item.status}
            onClick={() => chooseTab(item.status)}
            className="h-10 rounded-full px-5 text-sm"
          >
            {item.label}
          </Button>
        ))}
      </nav>

      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <section aria-labelledby="chef-applications-heading" className="space-y-4">
        <h2 id="chef-applications-heading" className="sr-only">
          Home Visit Chef applications
        </h2>
        {content}
      </section>
    </div>
  );
}