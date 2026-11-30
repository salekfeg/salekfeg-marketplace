// The position maths for the photo viewer. Plain arithmetic, so it can be checked without a browser.

// Moves from one photo to another, wrapping round: after the last comes the first, and before the
// first comes the last. Nonsense input gives 0, the first photo.
export function stepIndex(current: number, delta: number, length: number): number {
  if (
    !Number.isInteger(current) ||
    !Number.isInteger(delta) ||
    !Number.isInteger(length) ||
    length < 1
  ) {
    return 0;
  }
  const start = Math.min(length - 1, Math.max(0, current));
  return (((start + delta) % length) + length) % length;
}

// "3 of 8", counting from 1 as people do.
export function positionLabel(index: number, length: number): string {
  if (!Number.isInteger(index) || !Number.isInteger(length) || length < 1) return "";
  return `${Math.min(length - 1, Math.max(0, index)) + 1} of ${length}`;
}