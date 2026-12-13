import { describeAllergenStatus, type PublicAllergenStatus } from "@/lib/allergens";

// The allergen line under a dish on the public menu.
export function DishAllergenInfo({ status }: { status: PublicAllergenStatus }) {
  const { tone, text } = describeAllergenStatus(status);

  return (
    <p
      className={`mt-1 text-sm ${
        tone === "warning" ? "font-medium text-amber-700" : "text-muted-foreground"
      }`}
    >
      {text}
    </p>
  );
}