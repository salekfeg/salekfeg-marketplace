// Shrinks a photo in the browser before it is uploaded, so a 12 MB phone photo becomes a few hundred
// KB. The size maths is plain arithmetic, so it can be checked without a browser.

export const MAX_SIDE = 1600;

export type Size = { width: number; height: number };

// The size a picture should be shrunk to so that neither side is longer than "max".
// Pictures that already fit are left alone, and nothing is ever made bigger.
// Returns null for sizes that make no sense.
export function fitWithin(width: number, height: number, max: number): Size | null {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(max) ||
    width <= 0 ||
    height <= 0 ||
    max < 1
  ) {
    return null;
  }
  if (width <= max && height <= max) {
    return { width: Math.round(width), height: Math.round(height) };
  }

  const scale = max / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// Reads the chosen photo, draws it smaller onto a canvas and returns it as a JPEG file.
// White fills any see-through parts of a PNG, because JPEG has no transparency.
// Returns null when the browser cannot open the file.
export async function downscaleImage(
  file: File,
  maxSide: number = MAX_SIDE,
): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }

  try {
    const size = fitWithin(bitmap.width, bitmap.height, maxSide);
    if (!size) return null;

    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return null;

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);

    return await new Promise<File | null>((resolve) => {
      canvas.toBlob(
        (blob) =>
          resolve(
            blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : null,
          ),
        "image/jpeg",
        0.85,
      );
    });
  } finally {
    bitmap.close();
  }
}