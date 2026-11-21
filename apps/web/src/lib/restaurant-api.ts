import { apiRequest } from "@/lib/api";

export type ListingStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "SUSPENDED";

// What the API sends an owner about their own restaurant. It never includes the owner id.
export type OwnRestaurant = {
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
  imageUrl: string | null;
  status: ListingStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// A blank text field clears that detail. The API turns blank text into "nothing".
export type RestaurantInput = {
  name: string;
  description: string;
  cuisines: string[];
  phone: string;
  email: string;
  addressLine: string;
  city: string;
  postcode: string;
};

export function fetchMyRestaurant() {
  return apiRequest<{ restaurant: OwnRestaurant | null }>("/me/restaurant");
}

export function createMyRestaurant(input: RestaurantInput) {
  return apiRequest<{ restaurant: OwnRestaurant }>("/me/restaurant", {
    method: "POST",
    body: input,
  });
}

export function updateMyRestaurant(input: RestaurantInput) {
  return apiRequest<{ restaurant: OwnRestaurant }>("/me/restaurant", {
    method: "PATCH",
    body: input,
  });
}

export function submitMyRestaurant() {
  return apiRequest<{ restaurant: OwnRestaurant }>("/me/restaurant/submit", {
    method: "POST",
  });
}