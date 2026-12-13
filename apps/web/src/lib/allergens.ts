// The 14 regulated allergens, for the website. The same list lives in the API
// (apps/api/src/common/allergens.ts). A check script compares the two, so they cannot drift apart
// without being noticed. Check the list against the Food Standards Agency's page if the law changes.

export const ALLERGENS = [
  { code: "CELERY", label: "Celery" },
  { code: "GLUTEN", label: "Cereals containing gluten (wheat, rye, barley, oats)" },
  { code: "CRUSTACEANS", label: "Crustaceans (such as prawns, crab, lobster)" },
  { code: "EGGS", label: "Eggs" },
  { code: "FISH", label: "Fish" },
  { code: "LUPIN", label: "Lupin" },
  { code: "MILK", label: "Milk" },
  { code: "MOLLUSCS", label: "Molluscs (such as mussels, oysters, squid)" },
  { code: "MUSTARD", label: "Mustard" },
  { code: "PEANUTS", label: "Peanuts" },
  { code: "SESAME", label: "Sesame" },
  { code: "SOYBEANS", label: "Soybeans" },
  { code: "SULPHITES", label: "Sulphur dioxide and sulphites" },
  { code: "TREE_NUTS", label: "Tree nuts (such as almonds, hazelnuts, walnuts, cashews)" },
] as const;

export type AllergenCode = (typeof ALLERGENS)[number]["code"];

const CODES: readonly string[] = ALLERGENS.map((item) => item.code);

export function isAllergenCode(value: unknown): value is AllergenCode {
  return typeof value === "string" && CODES.includes(value);
}

// Ticks or unticks one allergen. The result only holds known codes, without repeats, in the order
// of the official list, so the same choice is always sent the same way.
export function toggleAllergen(list: readonly string[], code: string): string[] {
  const wanted = new Set(list.filter(isAllergenCode));
  if (isAllergenCode(code)) {
    if (wanted.has(code)) wanted.delete(code);
    else wanted.add(code);
  }
  return ALLERGENS.map((item) => item.code).filter((known) => wanted.has(known));
}

// What we may say about a dish. "UNCONFIRMED" means nobody has told us, which is NOT the same as
// "none". An allergen that is recorded is always shown, even if the dish was never confirmed.
export type AllergenSummary =
  | { state: "UNCONFIRMED" }
  | { state: "NONE" }
  | { state: "CONTAINS"; codes: AllergenCode[]; labels: string[] };

export function summarise(
  allergens: readonly string[] | null | undefined,
  confirmedAt: string | null,
): AllergenSummary {
  const present = new Set((allergens ?? []).filter(isAllergenCode));
  const codes = ALLERGENS.map((item) => item.code).filter((code) => present.has(code));

  if (codes.length > 0) {
    return {
      state: "CONTAINS",
      codes,
      labels: ALLERGENS.filter((item) => present.has(item.code)).map((item) => item.label),
    };
  }
  return confirmedAt ? { state: "NONE" } : { state: "UNCONFIRMED" };
}

// How many dishes still need allergen information. Hidden dishes cannot be ordered anyway, so they
// are not counted.
export function countUnconfirmed(
  categories: ReadonlyArray<{
    items: ReadonlyArray<{ availability: string; allergensConfirmedAt: string | null }>;
  }>,
): number {
  let count = 0;
  for (const category of categories) {
    for (const item of category.items) {
      if (item.availability !== "UNAVAILABLE" && item.allergensConfirmedAt === null) count += 1;
    }
  }
  return count;
}


// The words customers read about a dish's allergens, in one place, so the menu, the checkout and the
// order confirmation always say the same thing. Anything we do not recognise is treated as "not
// provided", never as "none".
export type PublicAllergenStatus =
  | { state: "UNCONFIRMED" }
  | { state: "NONE" }
  | { state: "CONTAINS"; labels: string[] };

export const UNCONFIRMED_TEXT =
  "Allergen information not provided. Ask the restaurant before ordering.";

export function describeAllergenStatus(
  status: PublicAllergenStatus | null | undefined,
): { tone: "warning" | "plain"; text: string } {
  if (status?.state === "NONE") {
    return { tone: "plain", text: "None of the 14 allergens" };
  }
  if (status?.state === "CONTAINS" && Array.isArray(status.labels)) {
    const labels = status.labels.filter(
      (label) => typeof label === "string" && label.trim() !== "",
    );
    if (labels.length > 0) {
      return { tone: "plain", text: `Contains: ${labels.join(", ")}` };
    }
  }
  return { tone: "warning", text: UNCONFIRMED_TEXT };
}