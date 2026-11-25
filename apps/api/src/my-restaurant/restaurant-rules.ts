// Makes a web-address-friendly version of a name: "Mama Put Kitchen" becomes "mama-put-kitchen".
// Accents are removed, anything else becomes a hyphen, and the result is at most 60 characters.
export function slugify(name: string, fallback = 'restaurant'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');

    return slug || fallback;
}

export interface SubmissionFields {
  name: string;
  description: string | null;
  cuisines: string[];
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  postcode: string | null;
}

const isBlank = (value: string | null) => value === null || value.trim() === '';

// What must be filled in before an application can be sent for review.
// Returns one plain-English message per missing item. An empty list means it is ready.
export function missingForSubmission(restaurant: SubmissionFields): string[] {
  const missing: string[] = [];

  if (isBlank(restaurant.name)) missing.push('Add a name before submitting.');
  if (isBlank(restaurant.description)) missing.push('Add a description before submitting.');
  if (restaurant.cuisines.length === 0) missing.push('Choose at least one cuisine before submitting.');
  if (isBlank(restaurant.phone)) missing.push('Add a phone number before submitting.');
  if (isBlank(restaurant.addressLine)) missing.push('Add a street address before submitting.');
  if (isBlank(restaurant.city)) missing.push('Add a city before submitting.');
  if (isBlank(restaurant.postcode)) missing.push('Add a postcode before submitting.');

  return missing;
}