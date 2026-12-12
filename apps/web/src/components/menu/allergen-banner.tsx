import { countUnconfirmed } from "@/lib/allergens";
import type { MenuCategory } from "@/lib/menu-api";

// A reminder at the top of the menu editor while any dish still needs allergen information.
export function AllergenBanner({ categories }: { categories: MenuCategory[] }) {
  const missing = countUnconfirmed(categories);
  if (missing === 0) return null;

  return (
    <div
      role="status"
      className="rounded-xl border border-secondary bg-secondary/15 p-4 text-sm"
    >
      <p className="font-semibold">
        {missing} {missing === 1 ? "dish needs" : "dishes need"} allergen
        information
      </p>
      <p className="mt-1 text-muted-foreground">
        Food businesses must give customers allergen information. Customers
        cannot order a dish until you have confirmed its allergens. Use{" "}
        <span className="font-medium">Set allergens</span> on each dish below.
      </p>
    </div>
  );
}