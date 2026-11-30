import { apiRequest } from "@/lib/api";
import type { UploadPermission } from "@/lib/image-api";

// What the API sends a chef about their own gallery photos. It never includes the profile id.
export type PortfolioImage = { id: string; imageUrl: string };

const BASE = "/me/chef/portfolio";

export function fetchMyPortfolio() {
  return apiRequest<{ images: PortfolioImage[] }>(BASE);
}

// Asks for permission to upload ONE image to ONE file name the API chooses.
export function requestPortfolioSignature() {
  return apiRequest<{ upload: UploadPermission }>(`${BASE}/signature`, {
    method: "POST",
  });
}

// The browser only ever sends back the file name it was given. The API reads the size and format
// from Cloudinary and builds the address itself.
export function confirmPortfolioImage(publicId: string) {
  return apiRequest<{ image: PortfolioImage }>(BASE, {
    method: "POST",
    body: { publicId },
  });
}

export function removePortfolioImage(id: string) {
  return apiRequest<{ message: string }>(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}