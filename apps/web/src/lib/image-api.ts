import { apiRequest } from "@/lib/api";

// What our API gives the browser to upload ONE image to ONE file name it chose.
// It never contains the API secret.
export type UploadPermission = {
  url: string;
  apiKey: string;
  timestamp: number;
  publicId: string;
  uploadPreset: string;
  signature: string;
  maxBytes: number;
  allowedFormats: string[];
};

export class UploadFailedError extends Error {
  constructor() {
    super(
      "The upload did not work. Please try a different JPEG, PNG or WebP image under 5 MB.",
    );
    this.name = "UploadFailedError";
  }
}

export function requestUploadSignature() {
  return apiRequest<{ upload: UploadPermission }>(
    "/me/restaurant/image/signature",
    { method: "POST" },
  );
}

// The browser only ever sends us the file name we gave it. We read the size and format from Cloudinary.
export function confirmCoverImage(publicId: string) {
  return apiRequest<{ imageUrl: string | null }>("/me/restaurant/image", {
    method: "POST",
    body: { publicId },
  });
}

export function removeCoverImage() {
  return apiRequest<{ imageUrl: null }>("/me/restaurant/image", {
    method: "DELETE",
  });
}

// Sends the file straight to Cloudinary, using only what our API gave us.
// Cloudinary's answer is not read: it can contain signatures, and we only need to know it worked.
export async function uploadSignedImage(
  upload: UploadPermission,
  file: File,
): Promise<void> {
  // Never send a file anywhere except Cloudinary's upload address.
  if (!upload.url.startsWith("https://api.cloudinary.com/v1_1/")) {
    throw new UploadFailedError();
  }

  const form = new FormData();
  form.append("file", file);
  form.append("api_key", upload.apiKey);
  form.append("timestamp", String(upload.timestamp));
  form.append("public_id", upload.publicId);
  form.append("upload_preset", upload.uploadPreset);
  form.append("signature", upload.signature);

  let response: Response;
  try {
    response = await fetch(upload.url, { method: "POST", body: form });
  } catch {
    throw new UploadFailedError();
  }
  if (!response.ok) {
    throw new UploadFailedError();
  }
}


// The chef profile photo uses the same upload flow, with its own endpoints.
export function requestChefPhotoSignature() {
  return apiRequest<{ upload: UploadPermission }>(
    "/me/chef/photo/signature",
    { method: "POST" },
  );
}

export function confirmChefPhoto(publicId: string) {
  return apiRequest<{ photoUrl: string | null }>("/me/chef/photo", {
    method: "POST",
    body: { publicId },
  });
}

export function removeChefPhoto() {
  return apiRequest<{ photoUrl: null }>("/me/chef/photo", {
    method: "DELETE",
  });
}