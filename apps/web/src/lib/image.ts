// Only addresses our own API built are ever shown. They look like this:
//   https://res.cloudinary.com/<cloud>/image/upload/f_auto,q_auto/<file name>
// This adds a width, so each page asks Cloudinary for a picture of the right size.
const OURS =
  /^https:\/\/res\.cloudinary\.com\/([A-Za-z0-9_-]+)\/image\/upload\/f_auto,q_auto\/([A-Za-z0-9/_-]+)$/;

// Returns a sized address, or null when the address is not one we built (the page then shows
// the placeholder instead). The width is kept between 100 and 2000 pixels.
export function imageVariant(
  url: string | null | undefined,
  width: number,
): string | null {
  if (!url) return null;
  const match = OURS.exec(url);
  if (!match) return null;

  const safeWidth = Number.isFinite(width)
    ? Math.min(2000, Math.max(100, Math.round(width)))
    : 800;
  return `https://res.cloudinary.com/${match[1]}/image/upload/f_auto,q_auto,w_${safeWidth},c_limit/${match[2]}`;
}


// Like imageVariant, but a square crop for a round profile photo. Cloudinary picks the most
// interesting part of the picture ("g_auto"), so faces stay in the circle. The size is kept
// between 40 and 800 pixels. Returns null when the address is not one we built.
export function avatarVariant(
  url: string | null | undefined,
  size: number,
): string | null {
  if (!url) return null;
  const match = OURS.exec(url);
  if (!match) return null;

  const safeSize = Number.isFinite(size)
    ? Math.min(800, Math.max(40, Math.round(size)))
    : 160;
  return `https://res.cloudinary.com/${match[1]}/image/upload/f_auto,q_auto,c_fill,g_auto,w_${safeSize},h_${safeSize}/${match[2]}`;
}