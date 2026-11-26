import { apiRequest } from "@/lib/api";
import type { ListingStatus } from "@/lib/restaurant-api";

// What the API sends a chef about their own profile. It never includes the user id.
export type OwnChef = {
  id: string;
  displayName: string;
  slug: string;
  bio: string | null;
  yearsOfExperience: number | null;
  specialities: string[];
  cuisines: string[];
  serviceAreas: string[];
  photoUrl: string | null;
  availableWeekdays: number[] | null;
  minimumNoticeDays: number;
  foodSafetyDeclaredAt: string | null;
  status: ListingStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// A blank bio clears it. A null number of years clears that too.
export type ChefInput = {
  displayName: string;
  bio: string;
  yearsOfExperience: number | null;
  specialities: string[];
  cuisines: string[];
  serviceAreas: string[];
  availableWeekdays: number[];
  minimumNoticeDays: number;
};

export function fetchMyChef() {
  return apiRequest<{ chef: OwnChef | null }>("/me/chef");
}

export function createMyChef(input: ChefInput) {
  return apiRequest<{ chef: OwnChef }>("/me/chef", {
    method: "POST",
    body: input,
  });
}

export function updateMyChef(input: ChefInput) {
  return apiRequest<{ chef: OwnChef }>("/me/chef", {
    method: "PATCH",
    body: input,
  });
}

// The API insists on the declaration being exactly true.
export function submitMyChef() {
  return apiRequest<{ chef: OwnChef }>("/me/chef/submit", {
    method: "POST",
    body: { foodSafetyDeclaration: true },
  });
}