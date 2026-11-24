import Image from "next/image";
import { PlaceholderImage } from "@/components/listings/placeholder-image";
import { imageVariant } from "@/lib/image";

// Shows a listing's photo, or the placeholder when there is none (or the address is not one we built).
// Cloudinary already resizes and optimises the picture, so Next.js does not process it a second time.
export function ListingImage({
  kind,
  src,
  alt,
  width,
  sizes,
}: {
  kind: "restaurant" | "chef";
  src: string | null | undefined;
  alt: string;
  width: number;
  sizes: string;
}) {
  const variant = imageVariant(src, width);
  if (!variant) return <PlaceholderImage kind={kind} />;

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-muted">
      <Image
        src={variant}
        alt={alt}
        fill
        sizes={sizes}
        unoptimized
        className="object-cover"
      />
    </div>
  );
}