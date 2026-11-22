"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ReviewActions } from "@/components/admin/review-actions";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import {
  listAdminRestaurants,
  reviewRestaurant,
  type AdminList,
  type AdminRestaurant,
  type ReviewAction,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import type { ListingStatus } from "@/lib/restaurant-api";
import { withNext } from "@/lib/safe-redirect";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const PAGE_PATH = "/admin";

const tabs: Array<{ status: ListingStatus; label: string; empty: string }> = [
  {
    status: "PENDING_APPROVAL",
    label: "Waiting for review",
    empty: "No applications are waiting for review.",
  },
  { status: "APPROVED", label: "Approved", empty: "No approved restaurants yet." },
  { status: "SUSPENDED", label: "Suspended", empty: "No suspended restaurants." },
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
  approve: "approved. It is now public and the owner has restaurant access.",
  reject: "rejected. The owner can see your reason.",
  suspend: "suspended. It is no longer public.",
  reinstate: "reinstated. It is public again.",
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(iso: string | null) {
  return iso ? dateFormat.format(new Date(iso)) : "Not yet";
}

type ListResult =
  | { kind: "ok"; data: AdminList }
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
    return { kind: "ok", data: await listAdminRestaurants({ status, page }) };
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

function RestaurantCard({
  restaurant,
  busy,
  onAct,
}: {
  restaurant: AdminRestaurant;
  busy: boolean;
  onAct: (action: ReviewAction, reason?: string) => Promise<void>;
}) {
  const address = [restaurant.addressLine, restaurant.postcode, restaurant.city]
    .filter(Boolean)
    .join(", ");
  const contact = [restaurant.phone, restaurant.email].filter(Boolean);

  return (
    <li className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{restaurant.name}</h3>
          <p className="text-sm text-muted-foreground">
            Web address: /restaurants/{restaurant.slug}
          </p>
        </div>
        <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold">
          {statusLabels[restaurant.status]}
        </span>
      </div>

      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Owner</dt>
          <dd className="font-medium">
            {restaurant.owner.firstName} {restaurant.owner.lastName}
          </dd>
          <dd>{restaurant.owner.email}</dd>
          {restaurant.owner.phone ? <dd>{restaurant.owner.phone}</dd> : null}
        </div>
        <div>
          <dt className="text-muted-foreground">Restaurant contact</dt>
          {contact.length > 0 ? (
            contact.map((line) => <dd key={line}>{line}</dd>)
          ) : (
            <dd>None given</dd>
          )}
        </div>
        <div>
          <dt className="text-muted-foreground">Address</dt>
          <dd>{address || "Not provided"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cuisines</dt>
          <dd>
            {restaurant.cuisines.length > 0
              ? restaurant.cuisines.join(", ")
              : "None chosen"}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Description</dt>
          <dd>{restaurant.description ?? "None given"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Submitted</dt>
          <dd>{formatDate(restaurant.submittedAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last reviewed</dt>
          <dd>{formatDate(restaurant.reviewedAt)}</dd>
        </div>
      </dl>

      {restaurant.rejectionReason ? (
        <p className="mt-4 rounded-xl border border-secondary bg-secondary/15 p-3 text-sm">
          <span className="font-semibold">Reason the owner can see: </span>
          {restaurant.rejectionReason}
        </p>
      ) : null}

      <div className="mt-4">
        <ReviewActions
          name={restaurant.name}
          status={restaurant.status}
          busy={busy}
          onAct={onAct}
        />
      </div>
    </li>
  );
}

export function AdminRestaurants() {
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
        // The session ended somewhere else. Update the header and the redirect follows.
        void refresh();
        return;
      }
      setLoaded({ key, result });
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, filter, page, key, refresh]);

  async function act(
    restaurant: AdminRestaurant,
    action: ReviewAction,
    reason?: string,
  ) {
    setBusyId(restaurant.id);
    setNotice(null);
    setActionError(null);
    try {
      await reviewRestaurant(restaurant.id, action, reason);
      setNotice(`${restaurant.name}: ${doneText[action]}`);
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
          {data.items.map((restaurant) => (
            <RestaurantCard
              key={restaurant.id}
              restaurant={restaurant}
              busy={busyId !== null}
              onAct={(action, reason) => act(restaurant, action, reason)}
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
      <nav
        aria-label="Filter by status"
        className="flex flex-wrap gap-2"
      >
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

      <section aria-labelledby="applications-heading" className="space-y-4">
        <h2 id="applications-heading" className="sr-only">
          Applications
        </h2>
        {content}
      </section>
    </div>
  );
}