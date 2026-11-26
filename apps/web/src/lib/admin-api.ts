import { apiRequest } from "@/lib/api";
import type { ListingStatus } from "@/lib/restaurant-api";

// What the API sends an administrator about a restaurant application.
// It includes the owner's contact details, but never a password hash.
export type AdminRestaurant = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  cuisines: string[];
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  city: string | null;
  postcode: string | null;
  status: ListingStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  owner: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
  };
};

export type AdminList = {
  items: AdminRestaurant[];
  total: number;
  page: number;
  pageSize: number;
};

export type ReviewAction = "approve" | "reject" | "suspend" | "reinstate";

export function listAdminRestaurants(query: {
  status: ListingStatus;
  page: number;
}) {
  const params = new URLSearchParams({ status: query.status });
  if (query.page > 1) params.set("page", String(query.page));
  return apiRequest<AdminList>(`/admin/restaurants?${params.toString()}`);
}

// Approve and reinstate send no body. Reject and suspend send a written reason.
export function reviewRestaurant(
  id: string,
  action: ReviewAction,
  reason?: string,
) {
  return apiRequest<{ restaurant: AdminRestaurant }>(
    `/admin/restaurants/${encodeURIComponent(id)}/${action}`,
    {
      method: "POST",
      body: reason === undefined ? undefined : { reason },
    },
  );
}


// What the API sends an administrator about a home chef application.
// It includes the chef's contact details, but never a password hash.
export type AdminChef = {
  id: string;
  displayName: string;
  slug: string;
  bio: string | null;
  yearsOfExperience: number | null;
  specialities: string[];
  cuisines: string[];
  serviceAreas: string[];
  availableWeekdays: number[] | null;
  minimumNoticeDays: number;
  foodSafetyDeclaredAt: string | null;
  status: ListingStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
  };
};

export type AdminChefList = {
  items: AdminChef[];
  total: number;
  page: number;
  pageSize: number;
};

export function listAdminChefs(query: { status: ListingStatus; page: number }) {
  const params = new URLSearchParams({ status: query.status });
  if (query.page > 1) params.set("page", String(query.page));
  return apiRequest<AdminChefList>(`/admin/chefs?${params.toString()}`);
}

// Approve and reinstate send no body. Reject and suspend send a written reason.
export function reviewChef(id: string, action: ReviewAction, reason?: string) {
  return apiRequest<{ chef: AdminChef }>(
    `/admin/chefs/${encodeURIComponent(id)}/${action}`,
    {
      method: "POST",
      body: reason === undefined ? undefined : { reason },
    },
  );
}