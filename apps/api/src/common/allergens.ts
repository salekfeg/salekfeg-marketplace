// The 14 regulated allergens that UK food businesses must tell customers about. Check this list
// against the Food Standards Agency's own page before relying on it, and again if the law changes.
// The codes are what we store. The labels are what customers read.

export const ALLERGENS = [
  { code: 'CELERY', label: 'Celery' },
  { code: 'GLUTEN', label: 'Cereals containing gluten (wheat, rye, barley, oats)' },
  { code: 'CRUSTACEANS', label: 'Crustaceans (such as prawns, crab, lobster)' },
  { code: 'EGGS', label: 'Eggs' },
  { code: 'FISH', label: 'Fish' },
  { code: 'LUPIN', label: 'Lupin' },
  { code: 'MILK', label: 'Milk' },
  { code: 'MOLLUSCS', label: 'Molluscs (such as mussels, oysters, squid)' },
  { code: 'MUSTARD', label: 'Mustard' },
  { code: 'PEANUTS', label: 'Peanuts' },
  { code: 'SESAME', label: 'Sesame' },
  { code: 'SOYBEANS', label: 'Soybeans' },
  { code: 'SULPHITES', label: 'Sulphur dioxide and sulphites' },
  { code: 'TREE_NUTS', label: 'Tree nuts (such as almonds, hazelnuts, walnuts, cashews)' },
] as const;

export type AllergenCode = (typeof ALLERGENS)[number]['code'];

export const ALLERGEN_CODES: readonly AllergenCode[] = ALLERGENS.map((item) => item.code);

export function isAllergenCode(value: unknown): value is AllergenCode {
  return typeof value === 'string' && (ALLERGEN_CODES as readonly string[]).includes(value);
}

// Keeps only known codes, removes repeats, and puts them in the order of the list above, so the same
// set of allergens is always stored and shown the same way.
export function normaliseAllergens(values: readonly unknown[]): AllergenCode[] {
  const wanted = new Set(values.filter(isAllergenCode));
  return ALLERGEN_CODES.filter((code) => wanted.has(code));
}

export function allergenLabel(code: string): string | null {
  return ALLERGENS.find((item) => item.code === code)?.label ?? null;
}

// What we may tell a customer about a dish. "UNCONFIRMED" means nobody has told us, which is NOT the
// same as "none". Any allergen that is recorded is always shown, even if the dish was never confirmed.
export type AllergenStatus =
  | { state: 'UNCONFIRMED' }
  | { state: 'NONE' }
  | { state: 'CONTAINS'; codes: AllergenCode[]; labels: string[] };

export function allergenStatus(
  allergens: readonly string[] | null | undefined,
  confirmedAt: Date | null,
): AllergenStatus {
  const codes = normaliseAllergens(allergens ?? []);
  if (codes.length > 0) {
    return {
      state: 'CONTAINS',
      codes,
      labels: codes.map((code) => allergenLabel(code) ?? code),
    };
  }
  return confirmedAt ? { state: 'NONE' } : { state: 'UNCONFIRMED' };
}