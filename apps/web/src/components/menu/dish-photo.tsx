"use client";

import { ImagePlus, UtensilsCrossed } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { PhotoCropDialog } from "@/components/listings/photo-crop-dialog";
import { apiRequest } from "@/lib/api";
import { imageVariant } from "@/lib/image";
import { uploadSignedImage, type UploadPermission } from "@/lib/image-api";

// A dish's picture, or one plain food icon when there is none.
export function DishThumb({ imageUrl, name }: { imageUrl: string | null; name: string }) {
  const src = imageVariant(imageUrl, 200);
  return (
    <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} loading="lazy" className="size-full object-cover" />
      ) : (
        <UtensilsCrossed aria-hidden="true" className="size-7 text-muted-foreground" />
      )}
    </span>
  );
}

// `base` is the API address of this dish's or specialty's picture.
export function DishPhotoEditor({ base, name, initial }: { base: string; name: string; initial: string | null }) {
  // The chosen file, while it is being cropped.
  const [cropping, setCropping] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(work: () => Promise<string | null>) {
    setBusy(true);
    setError("");
    try {
      setImageUrl(await work());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setBusy(false);
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) setCropping(URL.createObjectURL(file));
  }

  function closeCrop() {
    if (cropping) URL.revokeObjectURL(cropping);
    setCropping(null);
  }

  function upload(file: File) {
    closeCrop();
    void run(async () => {
      const { upload } = await apiRequest<{ upload: UploadPermission }>(`${base}/signature`, { method: "POST" });
      if (file.size > upload.maxBytes) throw new Error("Choose a photo under 5 MB.");
      await uploadSignedImage(upload, file);
      const saved = await apiRequest<{ imageUrl: string }>(base, {
        method: "POST",
        body: { publicId: upload.publicId },
      });
      return saved.imageUrl;
    });
  }

  return (
    <div className="flex flex-col items-center gap-2">
      {cropping ? <PhotoCropDialog square src={cropping} onUse={upload} onCancel={closeCrop} /> : null}
      <DishThumb imageUrl={imageUrl} name={name} />
      <label className="flex cursor-pointer items-center gap-1 text-sm font-medium focus-within:underline">
        <ImagePlus aria-hidden="true" className="size-4" />
        {busy ? "Working…" : imageUrl ? "Change" : "Add photo"}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={choose} />
      </label>
      {imageUrl ? (
        <button
          type="button"
          className="text-sm text-muted-foreground underline"
          disabled={busy}
          onClick={() => run(async () => (await apiRequest<{ imageUrl: null }>(base, { method: "DELETE" })).imageUrl)}
        >
          Remove
        </button>
      ) : null}
      {error ? <p role="alert" className="max-w-28 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
