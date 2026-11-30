"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { positionLabel, stepIndex } from "@/lib/gallery";
import { avatarVariant, imageVariant } from "@/lib/image";

type Photo = { id: string; imageUrl: string };

// The large-photo window. It is only created when someone opens a photo, so the big pictures
// are never downloaded before then.
function Viewer({
  name,
  photos,
  index,
  onChange,
  onClose,
}: {
  name: string;
  photos: Photo[];
  index: number;
  onChange: (next: number) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Opens the window as a real modal: the page behind is locked and focus stays inside.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const photo = photos[index];
  const src = photo ? imageVariant(photo.imageUrl, 1600) : null;
  const many = photos.length > 1;

  function onKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (!many) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      onChange(stepIndex(index, 1, photos.length));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      onChange(stepIndex(index, -1, photos.length));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label={`${name} gallery`}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        // Esc: close through our own state, so focus can go back to the thumbnail.
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the dark area around the window closes it.
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100vw-1.5rem)] max-w-4xl rounded-2xl border border-border bg-card p-0 text-card-foreground backdrop:bg-black/70"
    >
      <div className="p-3 sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <p role="status" aria-live="polite" className="text-sm font-medium">
            {positionLabel(index, photos.length)}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-9 rounded-full px-4 text-sm"
          >
            Close
          </Button>
        </div>

        <div className="relative mt-3 h-[60vh] w-full overflow-hidden rounded-xl bg-muted">
          {src ? (
            <Image
              key={photo.id}
              src={src}
              alt={`${name} gallery photo ${index + 1} of ${photos.length}`}
              fill
              sizes="(min-width: 896px) 864px, 100vw"
              unoptimized
              className="object-contain"
            />
          ) : null}
        </div>

        {many ? (
          <div className="mt-3 flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              aria-label="Previous photo"
              onClick={() => onChange(stepIndex(index, -1, photos.length))}
              className="h-10 rounded-full px-5 text-sm"
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-label="Next photo"
              onClick={() => onChange(stepIndex(index, 1, photos.length))}
              className="h-10 rounded-full px-5 text-sm"
            >
              Next
            </Button>
          </div>
        ) : null}

        {many ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Use the left and right arrow keys to move between photos.
          </p>
        ) : null}
      </div>
    </dialog>
  );
}

// The gallery on a chef's public page: a grid of small square photos, and a viewer for each.
export function ChefGallery({ name, images }: { name: string; images: Photo[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  function close() {
    setOpenIndex(null);
    // Puts focus back on the thumbnail that was opened, so keyboard users do not lose their place.
    opener.current?.focus();
  }

  if (images.length === 0) return null;

  return (
    <section aria-labelledby="gallery-heading">
      <h2 id="gallery-heading" className="text-2xl font-semibold">
        Gallery
      </h2>

      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {images.map((item, index) => {
          const thumb = avatarVariant(item.imageUrl, 400);
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-label={`Open photo ${index + 1} of ${images.length}`}
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setOpenIndex(index);
                }}
                className="relative block aspect-square w-full overflow-hidden rounded-xl border border-border bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {thumb ? (
                  <Image
                    src={thumb}
                    alt=""
                    fill
                    loading="lazy"
                    sizes="(min-width: 1024px) 160px, (min-width: 640px) 30vw, 45vw"
                    unoptimized
                    className="object-cover"
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {openIndex !== null ? (
        <Viewer
          name={name}
          photos={images}
          index={openIndex}
          onChange={setOpenIndex}
          onClose={close}
        />
      ) : null}
    </section>
  );
}