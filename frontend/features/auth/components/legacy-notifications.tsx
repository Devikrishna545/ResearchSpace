"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Bell, X } from "lucide-react";
import { legacyNoticeKey, type LegacyWarning } from "@/features/auth/notifications";

const SEEN_KEY = "research-assistant-legacy-notice";

export function LegacyNotifications({ warning }: { warning: LegacyWarning | null | undefined }) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const signature = warning ? legacyNoticeKey(warning) : null;

  useEffect(() => {
    const closeForSettings = () => setOpen(false);
    window.addEventListener("research-settings-open", closeForSettings);
    return () => window.removeEventListener("research-settings-open", closeForSettings);
  }, []);

  function showNotifications() {
    window.dispatchEvent(new Event("research-notifications-open"));
    setOpen(true);
    setToast(false);
  }

  useEffect(() => {
    if (!signature) return;
    let seen: string | null = null;
    try { seen = sessionStorage.getItem(SEEN_KEY); } catch { /* The bell remains available. */ }
    if (seen === signature) return;
    setToast(true);
    try { sessionStorage.setItem(SEEN_KEY, signature); } catch { /* The alert still appears. */ }
    const timer = window.setTimeout(() => setToast(false), 9000);
    return () => window.clearTimeout(timer);
  }, [signature]);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    function onPointerDown(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!warning) return null;
  return <div ref={root} className="relative">
    <button ref={trigger} type="button" className="btn relative h-10 w-10 p-0" aria-label="Notifications: 1 active warning" aria-haspopup="dialog" aria-expanded={open} aria-controls="legacy-notifications" onClick={() => open ? setOpen(false) : showNotifications()}>
      <Bell className="h-4 w-4" aria-hidden="true" />
      <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber px-1 text-[10px] font-bold text-ink">1</span>
    </button>
    {open ? <section ref={panel} id="legacy-notifications" role="dialog" aria-label="Notifications" tabIndex={-1} className="fixed inset-x-4 top-28 z-[90] rounded-2xl border border-line bg-paper p-5 text-sm text-ink shadow-soft sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(24rem,calc(100vw-2.5rem))]">
      <h2 className="mb-4 font-serif text-xl">Notifications</h2>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />Legacy data needs review</p>
        <p className="mt-2">{warning.foreign_key_violations} broken references and {warning.comparison_orphans} comparisons with missing papers.</p>
        <p className="mt-2 text-muted">{warning.message}</p>
      </div>
    </section> : null}
    {toast && typeof document !== "undefined" ? createPortal(
      <div role="alert" className="fixed right-4 top-28 z-[95] w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-ink shadow-soft sm:top-20">
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />Legacy data needs review</p>
          <button type="button" className="btn h-7 w-7 shrink-0 p-0" aria-label="Dismiss legacy alert" onClick={() => setToast(false)}><X className="h-3.5 w-3.5" /></button>
        </div>
        <p className="mt-2">{warning.foreign_key_violations} broken references · {warning.comparison_orphans} comparisons with missing papers.</p>
        <button className="mt-2 text-sm font-semibold text-indigo-deep underline" type="button" onClick={showNotifications}>View notification</button>
      </div>,
      document.body
    ) : null}
  </div>;
}
