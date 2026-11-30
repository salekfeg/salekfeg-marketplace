import { apiRequest } from "@/lib/api";

// These match what the public API sends. It never sends owner ids, emails, phone
// numbers or rejection reasons, so none of those appear here.

export type Paged<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type RestaurantSummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  cuisines: string[];
  city: string | null;
  imageUrl: string | null;
};

export type MenuItem = {
  id: string;
  name: string;
  description: string | null;
  priceInPence: number;
  availability: "AVAILABLE" | "SOLD_OUT";
  imageUrl: string | null;
};

export type MenuCategory = {
  id: string;
  name: string;
  items: MenuItem[];
};

export type RestaurantDetail = RestaurantSummary & {
  addressLine: string | null;
  postcode: string | null;
  categories: MenuCategory[];
};

export type ChefSummary = {
  id: string;
  displayName: string;
  slug: string;
  bio: string | null;
  yearsOfExperience: number | null;
  specialities: string[];
  cuisines: string[];
  serviceAreas: string[];
  photoUrl: string | null;
};

export type ChefPackage = {
  id: string;
  name: string;
  description: string | null;
  indicativePriceInPence: number;
};

export type ChefDetail = ChefSummary & {
  // 1 is Monday and 7 is Sunday. The database column can be empty.
  availableWeekdays: number[] | null;
  minimumNoticeDays: number;
  // The chef's gallery photos, in order. The addresses are ones our API built.
  portfolio: { id: string; imageUrl: string }[];
  packages: ChefPackage[];
};

export function fetchRestaurants(query: {
  city?: string;
  cuisine?: string;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (query.city) params.set("city", query.city);
  if (query.cuisine) params.set("cuisine", query.cuisine);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();

  return apiRequest<Paged<RestaurantSummary>>(
    `/restaurants${queryString ? `?${queryString}` : ""}`,
  );
}

export function fetchRestaurant(slug: string) {
  return apiRequest<RestaurantDetail>(
    `/restaurants/${encodeURIComponent(slug)}`,
  );
}

export function fetchChefs(query: {
  area?: string;
  cuisine?: string;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (query.area) params.set("area", query.area);
  if (query.cuisine) params.set("cuisine", query.cuisine);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();

  return apiRequest<Paged<ChefSummary>>(
    `/chefs${queryString ? `?${queryString}` : ""}`,
  );
}

export function fetchChef(slug: string) {
  return apiRequest<ChefDetail>(`/chefs/${encodeURIComponent(slug)}`);
}