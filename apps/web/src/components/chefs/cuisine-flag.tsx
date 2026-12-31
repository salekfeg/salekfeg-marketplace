import { Globe } from "lucide-react";

// Drawn here because Windows shows flag emoji as two letters.
const FLAGS: Record<string, React.ReactNode> = {
  Nigerian: (
    <>
      <path fill="#008751" d="M0 0h60v40H0z" />
      <path fill="#fff" d="M20 0h20v40H20z" />
    </>
  ),
  Ghanaian: (
    <>
      <path fill="#006b3f" d="M0 0h60v40H0z" />
      <path fill="#fcd116" d="M0 0h60v26.7H0z" />
      <path fill="#ce1126" d="M0 0h60v13.3H0z" />
      <path d="m30 13.3 4 12.3-10.4-7.6h12.8L26 25.6z" />
    </>
  ),
  Jamaican: (
    <>
      <path fill="#009b3a" d="M0 0h60v40H0z" />
      <path d="M0 0l30 20L0 40zM60 0 30 20l30 20z" />
      <path stroke="#fed100" strokeWidth="7" d="M0 0l60 40M60 0 0 40" />
    </>
  ),
};

export function CuisineFlag({ cuisine }: { cuisine: string }) {
  const flag = FLAGS[cuisine];
  return flag ? (
    <svg aria-hidden="true" viewBox="0 0 60 40" className="h-3 w-[18px] shrink-0 rounded-sm">
      {flag}
    </svg>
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
