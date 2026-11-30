// The position maths for the photo crop window. Everything here is plain arithmetic, so it can be
// checked without a browser.
//
// The picture is shown in a square frame (frameSize pixels on screen). At zoom 1 it just covers the
// frame. "offset" says how far the picture's centre has been moved from the frame's centre.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const OUTPUT_MAX = 800;
export const OUTPUT_MIN = 200;

export type CropState = { zoom: number; offsetX: number; offsetY: number };
export type Dims = { width: number; height: number };
export type SourceRect = { x: number; y: number; size: number };

export const INITIAL_CROP: CropState = { zoom: 1, offsetX: 0, offsetY: 0 };

const finiteOr = (value: number, fallback: number) =>
  Number.isFinite(value) ? value : fallback;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, finiteOr(zoom, MIN_ZOOM)));
}

// How many screen pixels one picture pixel takes up.
export function displayScale(image: Dims, frameSize: number, zoom: number): number {
  const cover = Math.max(frameSize / image.width, frameSize / image.height);
  return cover * clampZoom(zoom);
}

// Keeps the zoom in range and stops the picture being dragged so far that the frame shows empty space.
export function clampCrop(state: CropState, image: Dims, frameSize: number): CropState {
  const zoom = clampZoom(state.zoom);
  const scale = displayScale(image, frameSize, zoom);
  const maxX = Math.max(0, (image.width * scale - frameSize) / 2);
  const maxY = Math.max(0, (image.height * scale - frameSize) / 2);

  return {
    zoom,
    offsetX: Math.min(maxX, Math.max(-maxX, finiteOr(state.offsetX, 0))),
    offsetY: Math.min(maxY, Math.max(-maxY, finiteOr(state.offsetY, 0))),
  };
}

export function moveBy(
  state: CropState,
  dx: number,
  dy: number,
  image: Dims,
  frameSize: number,
): CropState {
  return clampCrop(
    {
      zoom: state.zoom,
      offsetX: state.offsetX + finiteOr(dx, 0),
      offsetY: state.offsetY + finiteOr(dy, 0),
    },
    image,
    frameSize,
  );
}

// Zooms in or out around the middle of the frame, so the spot in the middle stays in the middle.
export function zoomTo(
  state: CropState,
  nextZoom: number,
  image: Dims,
  frameSize: number,
): CropState {
  const zoom = clampZoom(nextZoom);
  const ratio = zoom / clampZoom(state.zoom);

  return clampCrop(
    { zoom, offsetX: state.offsetX * ratio, offsetY: state.offsetY * ratio },
    image,
    frameSize,
  );
}

// The square piece of the ORIGINAL picture that is inside the frame, in the picture's own pixels.
export function sourceRect(state: CropState, image: Dims, frameSize: number): SourceRect {
  const clamped = clampCrop(state, image, frameSize);
  const scale = displayScale(image, frameSize, clamped.zoom);

  // At zoom 1 the square is exactly as big as the picture's shorter side. Rounding can make it a
  // hair bigger, so it is never allowed to exceed the picture.
  const size = Math.min(frameSize / scale, image.width, image.height);

  const centreX = image.width / 2 - clamped.offsetX / scale;
  const centreY = image.height / 2 - clamped.offsetY / scale;

  // Rounding errors can push the edge a hair outside the picture, so pull it back in.
  // The upper limit is applied first and the lower limit last, so the result is never below 0.
  const x = Math.max(0, Math.min(image.width - size, centreX - size / 2));
  const y = Math.max(0, Math.min(image.height - size, centreY - size / 2));
  
  return { x, y, size };
}

// The finished picture is square, never bigger than 800 pixels and never smaller than 200.
export function outputSize(sourceSize: number): number {
  return Math.min(OUTPUT_MAX, Math.max(OUTPUT_MIN, Math.round(finiteOr(sourceSize, OUTPUT_MIN))));
}