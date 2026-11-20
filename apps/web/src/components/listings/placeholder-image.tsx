import { ChefHat, UtensilsCrossed } from "lucide-react";

// Stands in for a photo until real image uploads exist.
export function PlaceholderImage({ kind }: { kind: "restaurant" | "chef" }) {
  const Icon = kind === "chef" ? ChefHat : UtensilsCrossed;

  return (
    <div
      aria-hidden="true"
      className="flex aspect-video w-full items-center justify-center rounded-2xl bg-muted"
    >
      <Icon className="size-10 text-primary-dark" />
    </div>
  );
}