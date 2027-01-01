import { GH, JM, NG } from "country-flag-icons/react/3x2";
import { Globe } from "lucide-react";

// Flag pictures, because Windows shows flag emoji as two letters. To add a country, add one line.
const FLAGS: Record<string, typeof NG> = { Nigerian: NG, Ghanaian: GH, Jamaican: JM };

export function CuisineFlag({ cuisine }: { cuisine: string }) {
  const Flag = FLAGS[cuisine];
  return Flag ? (
    <Flag aria-hidden="true" className="h-3 w-[18px] shrink-0 rounded-sm" />
  ) : (
    <Globe aria-hidden="true" className="size-3.5 shrink-0" />
  );
}

export function OnlineDot() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      <span aria-hidden="true" className="size-2.5 rounded-full bg-green-500 motion-safe:animate-pulse" />
      Online
    </span>
  );
}
