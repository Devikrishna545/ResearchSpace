"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PanelHeader({ eyebrow, title, text, actions }: { eyebrow: string; title: string; text: string; actions?: ReactNode }) {
  return <header className="flex flex-wrap items-end justify-between gap-4">
    <div><p className="eyebrow mb-2">{eyebrow}</p><h2 className="font-serif text-4xl tracking-tight md:text-5xl">{title}</h2><p className="mt-3 max-w-2xl text-muted">{text}</p></div>
    {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
  </header>;
}

export function EmptyInset({ title, text }: { title: string; text: string }) {
  return <div className="rounded-3xl border border-dashed border-line bg-paper p-10 text-center"><h3 className="font-serif text-2xl">{title}</h3><p className="mt-2 text-muted">{text}</p></div>;
}

/**
 * Consistent module layout: a primary work area plus a right-hand context rail.
 * The rail sits beside the main column on wide screens and stacks on smaller ones.
 * `asideTrailing` ends the rail on wide screens but follows the main content on small
 * screens, so optional context (space memory) never pushes the primary work down.
 */
export function ModuleLayout({ header, main, aside, asideTrailing, footer, asideFirstOnMobile = false }: { header: ReactNode; main: ReactNode; aside?: ReactNode; asideTrailing?: ReactNode; footer?: ReactNode; asideFirstOnMobile?: boolean }) {
  const hasAside = Boolean(aside || asideTrailing);
  const trailingAfterMain = asideFirstOnMobile && asideTrailing;
  return <section className="space-y-5">
    {header}
    <div className={cn("grid gap-5", hasAside && "xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]")}>
      <div className={cn("min-w-0 space-y-5", asideFirstOnMobile && "order-2 xl:order-1")}>
        {main}
        {trailingAfterMain ? <div className="space-y-4 xl:hidden">{asideTrailing}</div> : null}
      </div>
      {hasAside ? <aside aria-label="Context" className={cn("min-w-0 space-y-4 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:self-start xl:overflow-y-auto xl:pb-2 xl:pr-1", asideFirstOnMobile && "order-1 xl:order-2")}>
        {aside}
        {asideTrailing ? <div className={cn("space-y-4", trailingAfterMain && "hidden xl:block")}>{asideTrailing}</div> : null}
      </aside> : null}
    </div>
    {footer}
  </section>;
}

export function RailCard({ title, icon, actions, children, className }: { title: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cn("panel p-4", className)}>
    <div className="mb-3 flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-serif text-xl">{icon}{title}</h3>{actions ? <div className="flex items-center gap-1">{actions}</div> : null}</div>
    {children}
  </section>;
}

export function SelectAllToggle({ checked, indeterminate, disabled, onToggle, label = "Select all" }: { checked: boolean; indeterminate?: boolean; disabled?: boolean; onToggle: () => void; label?: string }) {
  return <label className={cn("inline-flex cursor-pointer select-none items-center gap-2 text-sm text-muted", disabled && "cursor-not-allowed opacity-50")}>
    <input type="checkbox" className="h-4 w-4" checked={checked} disabled={disabled}
      ref={(element) => { if (element) element.indeterminate = Boolean(indeterminate) && !checked; }}
      onChange={onToggle} />
    {checked ? "Deselect all" : label}
  </label>;
}
