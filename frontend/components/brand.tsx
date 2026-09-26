import Image from "next/image";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return <Image src="/brand/tile-192.png" alt="" aria-hidden="true" width={36} height={36}
    className={cn("h-9 w-9 shrink-0", className)} />;
}

export function BrandWordmark({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center gap-2.5 whitespace-nowrap font-serif font-semibold tracking-tight text-ink", className)}>
    <BrandMark /><span>R<span className="text-indigo-deep">.</span>Space</span>
  </span>;
}

export function BrandLockup({ className }: { className?: string }) {
  return <Image src="/brand/lockup-840.png" alt="R.Space — Research Assistant" width={840} height={358}
    sizes="(max-width: 640px) 100vw, 420px" className={cn("h-auto w-full", className)} priority />;
}
