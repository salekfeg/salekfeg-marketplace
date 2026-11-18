// A visible notice for pages that still need legal review.
export function DraftNotice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="note"
      className="rounded-2xl border border-secondary bg-secondary/15 p-5 text-sm"
    >
      <p className="font-semibold">Draft for legal review</p>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  );
}