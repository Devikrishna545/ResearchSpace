import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 48 48" className={cn("h-9 w-9 shrink-0 text-indigo-deep", className)} fill="none">
    <rect x="1" y="1" width="46" height="46" rx="14" fill="rgb(var(--color-indigo-soft))" stroke="rgb(var(--color-line))" />
    <path d="M14.5 35V13.5h11c6.5 0 10.5 3.8 10.5 9.4 0 5.7-4.1 9.3-10.5 9.3h-11m11-9.3 10.4 12.1" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="37" cy="12" r="2.3" fill="currentColor" />
  </svg>;
}

export function BrandWordmark({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center gap-2.5 whitespace-nowrap font-serif font-semibold tracking-tight text-ink", className)}>
    <BrandMark /><span>R<span className="text-indigo-deep">.</span>Space</span>
  </span>;
}
