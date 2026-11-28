import Image from "next/image";
import { avatarVariant } from "@/lib/image";
import { initialsOf } from "@/lib/initials";

// Whole class names are written out here so Tailwind can see them.
const SIZES = {
  sm: {
    pixels: 160,
    box: "size-20",
    text: "text-2xl",
    hint: "80px",
  },
  lg: {
    pixels: 320,
    box: "size-32 sm:size-40",
    text: "text-4xl sm:text-5xl",
    hint: "(min-width: 640px) 160px, 128px",
  },
} as const;

// A round profile photo, or a round circle with the chef's initials when there is no photo.
// Pass alt="" when the name is written right next to it, so screen readers do not say it twice.
export function ChefAvatar({
  name,
  photoUrl,
  size,
  alt,
}: {
  name: string;
  photoUrl: string | null;
  size: keyof typeof SIZES;
  alt: string;
}) {
  const { pixels, box, text, hint } = SIZES[size];
  const src = avatarVariant(photoUrl, pixels);
  const decorative = alt === "";

  if (!src) {
    return (
      <div
        aria-hidden={decorative ? true : undefined}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : alt}
        className={`flex ${box} shrink-0 items-center justify-center rounded-full border border-border bg-muted ${text} font-semibold text-primary-dark`}
      >
        {initialsOf(name)}
      </div>
    );
  }

  return (
    <div
      className={`relative ${box} shrink-0 overflow-hidden rounded-full border border-border bg-muted`}
    >
      {/* Cloudinary already crops and resizes the picture, so Next.js does not process it again. */}
      <Image
        src={src}
        alt={alt}
        fill
        sizes={hint}
        unoptimized
        className="object-cover"
      />
    </div>
  );
}