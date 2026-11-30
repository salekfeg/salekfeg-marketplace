"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ReviewAction } from "@/lib/admin-api";
import type { ListingStatus } from "@/lib/restaurant-api";

const REASON_MIN = 5;
const REASON_MAX = 500;

// Which actions make sense for each status. The API enforces the same rules.
const actionsFor: Record<ListingStatus, ReviewAction[]> = {
  DRAFT: [],
  PENDING_APPROVAL: ["approve", "reject"],
  APPROVED: ["suspend"],
  REJECTED: [],
  SUSPENDED: ["reinstate"],
};

const info: Record<
  ReviewAction,
  { button: string; confirm: string; needsReason: boolean }
> = {
  approve: { button: "Approve", confirm: "Confirm approval", needsReason: false },
  reject: { button: "Reject", confirm: "Confirm rejection", needsReason: true },
  suspend: { button: "Suspend", confirm: "Confirm suspension", needsReason: true },
  reinstate: {
    button: "Reinstate",
    confirm: "Confirm reinstatement",
    needsReason: false,
  },
};

// What each action does, in words that fit the kind of thing being reviewed.
const notes: Record<"restaurant" | "chef", Record<ReviewAction, string>> = {
  restaurant: {
    approve:
      "Approving makes this restaurant public and gives the owner the restaurant owner role.",
    reject: "The owner will see your reason, and can edit and submit again.",
    suspend:
      "Suspending hides this restaurant from customers and stops the owner editing it. The owner will see your reason.",
    reinstate: "Reinstating makes this restaurant public again.",
  },
  chef: {
    approve:
      "Approving makes this profile public and gives the chef the home visit chef role.",
    reject: "The chef will see your reason, and can edit and submit again.",
    suspend:
      "Suspending hides this profile from customers and stops the chef editing it. The chef will see your reason.",
    reinstate: "Reinstating makes this profile public again.",
  },
};

export function ReviewActions({
  name,
  status,
  busy,
  onAct,
  kind = "restaurant",
}: {
  name: string;
  status: ListingStatus;
  busy: boolean;
  onAct: (action: ReviewAction, reason?: string) => Promise<void>;
  kind?: "restaurant" | "chef";
}) {
  const reasonId = useId();
  const [open, setOpen] = useState<ReviewAction | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const available = actionsFor[status];
  if (available.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No actions are available for this status.
      </p>
    );
  }

  function reset(next: ReviewAction | null) {
    setOpen(next);
    setReason("");
    setReasonError(null);
  }

  async function confirm(action: ReviewAction) {
    if (!info[action].needsReason) {
      await onAct(action);
      reset(null);
      return;
    }

    const text = reason.trim();
    if (text.length < REASON_MIN || text.length > REASON_MAX) {
      setReasonError(
        `Give a reason of ${REASON_MIN} to ${REASON_MAX} characters. They will be able to read it.`,
      );
      return;
    }
    await onAct(action, text);
    reset(null);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {available.map((action) => (
          <Button
            key={action}
            type="button"
            variant={open === action ? "default" : "outline"}
            disabled={busy}
            aria-label={`${info[action].button} ${name}`}
            aria-expanded={open === action}
            onClick={() => reset(open === action ? null : action)}
            className="h-10 rounded-full px-5 text-sm"
          >
            {info[action].button}
          </Button>
        ))}
      </div>

      {open ? (
        <div className="space-y-3 rounded-xl border border-border bg-background p-4">
          <p className="text-sm text-muted-foreground">{notes[kind][open]}</p>

          {info[open].needsReason ? (
            <div>
              <label htmlFor={reasonId} className="text-sm font-medium">
                Reason (they can read this)
              </label>
              <textarea
                id={reasonId}
                rows={3}
                maxLength={REASON_MAX}
                value={reason}
                disabled={busy}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError(null);
                }}
                aria-invalid={reasonError ? true : undefined}
                aria-describedby={reasonError ? `${reasonId}-error` : undefined}
                className="mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30"
              />
              {reasonError ? (
                <p
                  id={`${reasonId}-error`}
                  className="mt-1 text-sm text-destructive"
                >
                  {reasonError}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => confirm(open)}
              className="h-10 rounded-full px-5 text-sm"
            >
              {busy ? "Working..." : info[open].confirm}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => reset(null)}
              className="h-10 rounded-full px-5 text-sm"
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}