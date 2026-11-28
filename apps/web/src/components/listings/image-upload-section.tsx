"use client";

import { useId, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ListingImage } from "@/components/listings/listing-image";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  UploadFailedError,
  uploadSignedImage,
  type UploadPermission,
} from "@/lib/image-api";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

// One upload section for any kind of listing photo. The page gives it the three API calls:
// ask for an upload permission, confirm an upload, remove the image.
// The checks here are a courtesy for quick feedback. Our API checks the real format and size
// again after the upload, and that is the check that counts.
export function ImageUploadSection({
  heading,
  help,
  kind,
  imageUrl,
  alt,
  emptyLabel,
  updatedMessage,
  removedMessage,
  removeQuestion,
  locked = false,
  lockedNote,
  onRequestUpload,
  onConfirm,
  onRemove,
  onChange,
}: {
  heading: string;
  help: string;
  kind: "restaurant" | "chef";
  imageUrl: string | null;
  alt: string;
  emptyLabel: string;
  updatedMessage: string;
  removedMessage: string;
  removeQuestion: string;
  locked?: boolean;
  lockedNote?: string;
  onRequestUpload: () => Promise<UploadPermission>;
  onConfirm: (publicId: string) => Promise<string | null>;
  onRemove: () => Promise<void>;
  onChange: (imageUrl: string | null) => void;
}) {
  const headingId = useId();
  const { refresh } = useAuth();
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  function showFailure(caught: unknown) {
    if (caught instanceof ApiError && caught.status === 401) {
      void refresh();
      return;
    }
    setError(
      caught instanceof ApiError || caught instanceof UploadFailedError
        ? caught.message
        : GENERIC_MESSAGE,
    );
  }

  async function onChoose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Lets the same file be chosen again later.
    event.target.value = "";
    if (!file) return;

    setNotice(null);
    setError(null);
    setConfirmingRemove(false);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("That image is larger than 5 MB. Please choose a smaller one.");
      return;
    }

    setBusy("upload");
    try {
      const upload = await onRequestUpload();
      await uploadSignedImage(upload, file);
      const url = await onConfirm(upload.publicId);
      onChange(url);
      setNotice(updatedMessage);
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  async function onRemoveClick() {
    setNotice(null);
    setError(null);
    setBusy("remove");
    try {
      await onRemove();
      onChange(null);
      setConfirmingRemove(false);
      setNotice(removedMessage);
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
    >
      <div>
        <h2 id={headingId} className="text-xl font-semibold">
          {heading}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{help}</p>
      </div>

      {imageUrl ? (
        <ListingImage
          kind={kind}
          src={imageUrl}
          alt={alt}
          width={800}
          sizes="(min-width: 768px) 672px, 100vw"
        />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-2xl border border-dashed border-border bg-muted text-sm text-muted-foreground">
          {emptyLabel}
        </div>
      )}

      {locked && lockedNote ? (
        <p className="rounded-xl border border-border bg-muted p-3 text-sm">
          {lockedNote}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}
      {busy === "upload" ? (
        <p role="status" className="text-sm text-muted-foreground">
          Uploading your image...
        </p>
      ) : null}

      {locked ? null : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label
              className={`inline-flex h-11 cursor-pointer items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:bg-primary/80 ${
                busy !== null ? "pointer-events-none opacity-60" : ""
              }`}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy !== null}
                onChange={onChoose}
                className="sr-only"
              />
              {imageUrl ? "Replace image" : "Choose image"}
            </label>

            {imageUrl ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null}
                onClick={() => setConfirmingRemove((value) => !value)}
                className="h-11 rounded-full px-6 text-sm"
              >
                Remove image
              </Button>
            ) : null}
          </div>

          {confirmingRemove ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3 text-sm">
              <span>{removeQuestion}</span>
              <Button
                type="button"
                disabled={busy !== null}
                onClick={onRemoveClick}
                className="h-9 rounded-full px-4 text-sm"
              >
                {busy === "remove" ? "Removing..." : "Yes, remove it"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => setConfirmingRemove(false)}
                className="h-9 rounded-full px-4 text-sm"
              >
                Cancel
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}