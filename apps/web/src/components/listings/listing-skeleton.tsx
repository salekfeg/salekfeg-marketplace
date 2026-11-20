// Shown while the API answers. It is part of the page that is sent straight away.
export function ListingSkeleton() {
  return (
    <div
      role="status"
      className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
    >
      <span className="sr-only">Loading</span>
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="animate-pulse rounded-3xl border border-border bg-card p-5"
        >
          <div className="aspect-video rounded-2xl bg-muted" />
          <div className="mt-4 h-5 w-2/3 rounded bg-muted" />
          <div className="mt-3 h-4 w-1/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div
      role="status"
      className="mx-auto w-full max-w-4xl animate-pulse px-6 pb-16 pt-10"
    >
      <span className="sr-only">Loading</span>
      <div className="aspect-video rounded-2xl bg-muted" />
      <div className="mt-6 h-9 w-1/2 rounded bg-muted" />
      <div className="mt-4 h-4 w-1/3 rounded bg-muted" />
      <div className="mt-10 h-40 rounded-2xl bg-muted" />
    </div>
  );
}