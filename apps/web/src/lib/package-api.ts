import { apiRequest } from "@/lib/api";

// What the API sends a chef about their own packages. It never includes the profile id.
export type ChefPackage = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  indicativePriceInPence: number;
  isActive: boolean;
};

// A blank description clears it. The price is a whole number of pence.
export type PackageInput = {
  name: string;
  description: string;
  indicativePriceInPence: number;
  isActive: boolean;
};

const BASE = "/me/chef/packages";

export function fetchMyPackages() {
  return apiRequest<{ packages: ChefPackage[] }>(BASE);
}

export function createPackage(input: PackageInput) {
  return apiRequest<{ chefPackage: ChefPackage }>(BASE, {
    method: "POST",
    body: input,
  });
}

// Only the fields sent are changed.
export function updatePackage(id: string, changes: Partial<PackageInput>) {
  return apiRequest<{ chefPackage: ChefPackage }>(
    `${BASE}/${encodeURIComponent(id)}`,
    { method: "PATCH", body: changes },
  );
}

export function deletePackage(id: string) {
  return apiRequest<{ message: string }>(
    `${BASE}/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}