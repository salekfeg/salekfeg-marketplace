"use client";

import Image from "next/image";
import { useEffect, useId, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { UploadFailedError, uploadSignedImage } from "@/lib/image-api";
import { imageVariant } from "@/lib/image";
import {
  confirmPortfolioImage,
  fetchMyPortfolio,
  removePortfolioImage,
  requestPortfolioSignature,
  type PortfolioImage,
} from "@/lib/portfolio-api";
import { downscaleImage } from "@/lib/resize";
import type { ListingStatus } from "@/lib/restaurant-api";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Must match MAX_PORTFOLIO_IMAGES in the API. The API is the one that enforces it.
const MAX_PHOTOS = 8;
// Photos are shrunk in the browser before uploading, so the chosen file can be big.
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

type Loaded =
  | { kind: "ok"; images: PortfolioImage[] }
  | { kind: "error"; message: string };

type LoadResult = Loaded | { kind: "unauthorized" };

// Fetches the chef's gallery. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { images } = await fetchMyPortfolio();
    return { kind: "ok", images };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

export function ChefPortfolio({ status }: { status: ListingStatus }) {
  const headingId = useId();
  const { refresh } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState<"prepare" | "upload" | "remove" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // Same rule as the API: the gallery is locked while pending review or suspended.
  const locked = status === "PENDING_APPROVAL" || status === "SUSPENDED";

  // Loads the gallery. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
        return;
      }
      setLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, refresh]);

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

  const images = loaded?.kind === "ok" ? loaded.images : [];
  const full = images.length >= MAX_PHOTOS;

  async function onChoose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Lets the same file be chosen again later.
    event.target.value = "";
    if (!file) return;

    setNotice(null);
    setError(null);
    setRemovingId(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError(
        file.type === "image/heic" || file.type === "image/heif"
          ? "HEIC photos cannot be opened here. Please convert it to a JPEG first."
          : "Please choose a JPEG, PNG or WebP image.",
      );
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError("That image is larger than 20 MB. Please choose a smaller one.");
      return;
    }

    setBusy("prepare");
    try {
      const small = await downscaleImage(file);
      if (!small) {
        setError("We could not open that image. Please try a different photo.");
        return;
      }

      setBusy("upload");
      const { upload } = await requestPortfolioSignature();
      await uploadSignedImage(upload, small);
      await confirmPortfolioImage(upload.publicId);
      setNotice("Photo added to your gallery.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
      setReloadKey((value) => value + 1);
    }
  }

  async function onRemove(id: string) {
    setNotice(null);
    setError(null);
    setBusy("remove");
    try {
      await removePortfolioImage(id);
      setRemovingId(null);
      setNotice("Photo removed from your gallery.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
      setReloadKey((value) => value + 1);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
    >
      <div>
        <h2 id={headingId} className="text-xl font-semibold">
          Gallery
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Show customers your cooking with up to {MAX_PHOTOS} photos of your
          dishes. Choose a JPEG, PNG or WebP photo up to 20 MB. It is made
          smaller before it uploads. Only upload photos you own or have
          permission to use.
        </p>
      </div>

      {locked ? (
        <p className="rounded-xl border border-border bg-muted p-3 text-sm">
          You cannot change your gallery while your application is being
          reviewed or your profile is suspended.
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
      {busy === "prepare" || busy === "upload" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {busy === "prepare" ? "Preparing your photo..." : "Uploading your photo..."}
        </p>
      ) : null}

      {loaded === null ? (
        <p role="status" className="text-muted-foreground">
          Loading your gallery...
        </p>
      ) : loaded.kind === "error" ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {loaded.message}
        </div>
      ) : (
        <>
          <p className="text-sm font-medium">
            {images.length} of {MAX_PHOTOS} photos
          </p>

          {images.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              You have not added any photos yet.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {images.map((item, index) => {
                const thumb = imageVariant(item.imageUrl, 400);
                return (
                  <li key={item.id} className="space-y-2">
                    <div className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted">
                      {thumb ? (
                        <Image
                          src={thumb}
                          alt={`Gallery photo ${index + 1}`}
                          fill
                          sizes="(min-width: 1024px) 160px, (min-width: 640px) 30vw, 45vw"
                          unoptimized
                          className="object-cover"
                        />
                      ) : null}
                    </div>

                    {locked ? null : removingId === item.id ? (
                      <div className="space-y-2 rounded-xl border border-border bg-background p-2 text-sm">
                        <p>Remove this photo?</p>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => onRemove(item.id)}
                            className="h-8 rounded-full px-3 text-xs"
                          >
                            {busy === "remove" ? "Removing..." : "Yes, remove"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busy !== null}
                            onClick={() => setRemovingId(null)}
                            className="h-8 rounded-full px-3 text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy !== null}
                        aria-label={`Remove gallery photo ${index + 1}`}
                        onClick={() => setRemovingId(item.id)}
                        className="h-8 w-full rounded-full px-3 text-xs"
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {locked ? null : (
            <div className="space-y-2">
              <label
                className={`inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors focus-within:ring-3 focus-within:ring-ring/50 ${
                  busy !== null || full
                    ? "pointer-events-none opacity-60"
                    : "cursor-pointer hover:bg-primary/80"
                }`}
              >
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy !== null || full}
                  onChange={onChoose}
                  className="sr-only"
                />
                Add photo
              </label>
              {full ? (
                <p className="text-sm text-muted-foreground">
                  You have reached the limit of {MAX_PHOTOS} photos. Remove one
                  to add another.
                </p>
              ) : null}
            </div>
          )}
        </>
      )}
    </section>
  );
}