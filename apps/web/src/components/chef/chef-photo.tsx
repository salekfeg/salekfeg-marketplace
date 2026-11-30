"use client";

import { ImageUploadSection } from "@/components/listings/image-upload-section";
import {
  confirmChefPhoto,
  removeChefPhoto,
  requestChefPhotoSignature,
} from "@/lib/image-api";
import type { ListingStatus } from "@/lib/restaurant-api";

// The chef's profile photo. Same rule as packages and days off: it is locked while the
// application is being reviewed or the profile is suspended.
export function ChefPhoto({
  photoUrl,
  name,
  status,
  onChange,
}: {
  photoUrl: string | null;
  name: string;
  status: ListingStatus;
  onChange: (photoUrl: string | null) => void;
}) {
  const locked = status === "PENDING_APPROVAL" || status === "SUSPENDED";

  return (
    <ImageUploadSection
      heading="Profile photo"
      help="A photo customers see on your profile, shown in a circle. Choose a JPEG, PNG or WebP photo up to 20 MB, then move and zoom it before it uploads. Only upload photos you own or have permission to use."
      kind="chef"
      crop="circle"
      name={name}
      imageUrl={photoUrl}
      alt={`Photo of ${name}`}
      emptyLabel="No photo yet"
      updatedMessage="Your profile photo has been updated."
      removedMessage="Your profile photo has been removed."
      removeQuestion="Remove your profile photo? This cannot be undone."
      locked={locked}
      lockedNote="You cannot change your photo while your application is being reviewed or your profile is suspended."
      onRequestUpload={async () => (await requestChefPhotoSignature()).upload}
      onConfirm={async (publicId) => (await confirmChefPhoto(publicId)).photoUrl}
      onRemove={async () => {
        await removeChefPhoto();
      }}
      onChange={onChange}
    />
  );
}