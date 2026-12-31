"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  INITIAL_CROP,
  MAX_ZOOM,
  MIN_ZOOM,
  displayScale,
  moveBy,
  outputSize,
  sourceRect,
  zoomTo,
  type CropState,
  type Dims,
} from "@/lib/crop";

const FRAME = 288;
const KEY_STEP = 12;
const ZOOM_STEP = 0.25;

// Draws the part of the picture inside the frame onto a square canvas and turns it into a JPEG file.
// White fills any see-through parts of a PNG, because JPEG has no transparency.
function exportCrop(
  image: HTMLImageElement,
  state: CropState,
  dims: Dims,
): Promise<File | null> {
  const rect = sourceRect(state, dims, FRAME);
  const size = outputSize(rect.size);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, rect.x, rect.y, rect.size, rect.size, 0, 0, size, size);

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) =>
        resolve(blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : null),
      "image/jpeg",
      0.9,
    );
  });
}

// A window that lets someone move and zoom a photo inside a circle, then use what is in the circle.
// "src" is a temporary address for the chosen file. The parent creates it and cleans it up.
export function PhotoCropDialog({
  src,
  onUse,
  onCancel,
  square = false,
}: {
  src: string;
  onUse: (file: File) => void;
  onCancel: () => void;
  square?: boolean; // food photos; profile photos are round
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const [dims, setDims] = useState<Dims | null>(null);
  const [crop, setCrop] = useState<CropState>(INITIAL_CROP);
  const [loadFailed, setLoadFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Opens the window as a real modal: the page behind is locked, focus stays inside, Esc closes it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const ready = dims !== null && !working;

  function changeZoom(next: number) {
    if (!dims) return;
    setCrop((previous) => zoomTo(previous, next, dims, FRAME));
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!ready) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY };
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const last = drag.current;
    if (!last || !dims) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    drag.current = { x: event.clientX, y: event.clientY };
    setCrop((previous) => moveBy(previous, dx, dy, dims, FRAME));
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!ready || !dims) return;
    const step = event.shiftKey ? KEY_STEP * 3 : KEY_STEP;

    let handled = true;
    switch (event.key) {
      case "ArrowLeft":
        setCrop((previous) => moveBy(previous, -step, 0, dims, FRAME));
        break;
      case "ArrowRight":
        setCrop((previous) => moveBy(previous, step, 0, dims, FRAME));
        break;
      case "ArrowUp":
        setCrop((previous) => moveBy(previous, 0, -step, dims, FRAME));
        break;
      case "ArrowDown":
        setCrop((previous) => moveBy(previous, 0, step, dims, FRAME));
        break;
      case "+":
      case "=":
        changeZoom(crop.zoom + ZOOM_STEP);
        break;
      case "-":
      case "_":
        changeZoom(crop.zoom - ZOOM_STEP);
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  async function useThisPhoto() {
    const image = imageRef.current;
    if (!image || !dims) return;

    setWorking(true);
    setMessage(null);
    const file = await exportCrop(image, crop, dims);
    if (!file) {
      setWorking(false);
      setMessage("We could not prepare that photo. Please try a different one.");
      return;
    }
    onUse(file);
  }

  // Where the picture sits inside the frame. It stays invisible until its size is known.
  let imageStyle: React.CSSProperties = { opacity: 0 };
  if (dims) {
    const scale = displayScale(dims, FRAME, crop.zoom);
    const width = dims.width * scale;
    const height = dims.height * scale;
    imageStyle = {
      width,
      height,
      left: FRAME / 2 - width / 2 + crop.offsetX,
      top: FRAME / 2 - height / 2 + crop.offsetY,
    };
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="crop-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-border bg-card p-5 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id="crop-title" className="text-xl font-semibold">
        Crop your photo
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Drag the photo to move it. Visitors will see what is inside the {square ? "square" : "circle"}.
      </p>

      <div className="mt-4">
        <div
          role="group"
          tabIndex={0}
          aria-label="Photo position. Drag to move it, or use the arrow keys. Press plus or minus to zoom."
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative mx-auto cursor-grab touch-none overflow-hidden rounded-xl bg-muted outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
          style={{ width: FRAME, height: FRAME }}
        >
          {/* A temporary local picture, so the Next.js image component does not apply. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imageRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) {
                setDims({ width: naturalWidth, height: naturalHeight });
              } else {
                setLoadFailed(true);
              }
            }}
            onError={() => setLoadFailed(true)}
            className="pointer-events-none absolute max-w-none"
            style={imageStyle}
          />
          <div
            aria-hidden="true"
            className={`${square ? "rounded-xl" : "rounded-full"} pointer-events-none absolute inset-0 border-2 border-white shadow-[0_0_0_999px_rgba(0,0,0,0.55)]`}
          />
        </div>
      </div>

      {loadFailed ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          We could not open that image. Please choose a JPEG, PNG or WebP photo.
        </p>
      ) : (
        <div className="mt-4 flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!ready || crop.zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            onClick={() => changeZoom(crop.zoom - ZOOM_STEP)}
            className="size-10 shrink-0 rounded-full p-0 text-lg"
          >
            −
          </Button>
          <input
            type="range"
            aria-label="Zoom"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            disabled={!ready}
            onChange={(event) => changeZoom(Number(event.target.value))}
            className="h-10 w-full accent-primary"
          />
          <Button
            type="button"
            variant="outline"
            disabled={!ready || crop.zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            onClick={() => changeZoom(crop.zoom + ZOOM_STEP)}
            className="size-10 shrink-0 rounded-full p-0 text-lg"
          >
            +
          </Button>
        </div>
      )}

      {message ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {message}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={working}
          onClick={onCancel}
          className="h-10 rounded-full px-5 text-sm"
        >
          Cancel
        </Button>
        {loadFailed ? null : (
          <Button
            type="button"
            disabled={!ready}
            onClick={useThisPhoto}
            className="h-10 rounded-full px-5 text-sm"
          >
            {working ? "Preparing..." : "Use this photo"}
          </Button>
        )}
      </div>
    </dialog>
  );
}