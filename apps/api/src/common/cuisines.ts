// The cuisines a restaurant or chef may choose. The website's filters must use the same labels.
export const CUISINES = [
  'Nigerian',
  'Ghanaian',
  'Jamaican',
  'Other African',
  'Other Caribbean',
] as const;

export type Cuisine = (typeof CUISINES)[number];