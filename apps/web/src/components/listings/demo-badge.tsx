import { isDemoName } from "@/lib/format";

// Shown next to sample records only.
export function DemoBadge({ name }: { name: string }) {
  if (!isDemoName(name)) return null;

  return (
    <span className="rounded-full border border-secondary bg-secondary/20 px-2 py-0.5 text-xs font-semibold">
      Demo
    </span>
  );
}