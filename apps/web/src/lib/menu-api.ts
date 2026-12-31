import { apiRequest } from "@/lib/api";

export type Availability = "AVAILABLE" | "SOLD_OUT" | "UNAVAILABLE";

// What the API sends an owner about their own menu. It never includes the restaurant id.
// "allergensConfirmedAt" is empty until the restaurant has confirmed the dish's allergen information.
export type MenuItem = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceInPence: number;
  imageUrl: string | null;
  availability: Availability;
  allergens: string[];
  allergensConfirmedAt: string | null;
};

export type MenuCategory = {
  id: string;
  name: string;
  items: MenuItem[];
};

export type ItemInput = {
  categoryId: string;
  name: string;
  description: string;
  priceInPence: number;
  availability: Availability;
};

const BASE = "/me/restaurant/menu";

export function fetchMyMenu() {
  return apiRequest<{ categories: MenuCategory[] }>(BASE);
}

export function createCategory(name: string) {
  return apiRequest<{ category: { id: string; name: string } }>(
    `${BASE}/categories`,
    { method: "POST", body: { name } },
  );
}

export function renameCategory(id: string, name: string) {
  return apiRequest<{ category: { id: string; name: string } }>(
    `${BASE}/categories/${encodeURIComponent(id)}`,
    { method: "PATCH", body: { name } },
  );
}

export function deleteCategory(id: string) {
  return apiRequest<{ message: string }>(
    `${BASE}/categories/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function createItem(input: ItemInput) {
  return apiRequest<{ item: MenuItem }>(`${BASE}/items`, {
    method: "POST",
    body: input,
  });
}

// Only the fields sent are changed. A blank description clears it.
export function updateItem(
  id: string,
  changes: Partial<
    Pick<
      ItemInput,
      "name" | "description" | "priceInPence" | "availability" | "categoryId"
    >
  >,
) {
  return apiRequest<{ item: MenuItem }>(
    `${BASE}/items/${encodeURIComponent(id)}`,
    { method: "PATCH", body: changes },
  );
}

export function deleteItem(id: string) {
  return apiRequest<{ message: string }>(
    `${BASE}/items/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

// Sets a dish's allergens and marks it confirmed. An empty list means "none of the 14 allergens".
export function setItemAllergens(id: string, allergens: string[]) {
  return apiRequest<{ item: MenuItem }>(
    `${BASE}/items/${encodeURIComponent(id)}/allergens`,
    { method: "PUT", body: { allergens } },
  );
}