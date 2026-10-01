"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { Brain, ChevronDown, ChevronsDownUp, ChevronsUpDown, CircleCheck, CircleHelp, Lightbulb, MessageSquare, RefreshCw, RotateCcw, X } from "lucide-react";
import type { Memory } from "@/lib/types";
import { hasMoreDetail, memoryHeadline, memoryKey } from "@/features/spaces/memory-items";
import { cn, dateLabel } from "@/lib/utils";
import { Markdown } from "@/components/ui/markdown";
import { RailCard } from "@/components/ui/module-layout";

const resolvedStorageKey = (spaceId: string) => `r-space:memory-resolved:${spaceId}`;

/**
 * Space memory lives in each module's context rail. It stays closed until the user
 * opens it, then shows the rolling summary plus interactive findings and open questions.
 */
export function SpaceMemoryCard({ spaceId, memory, loading, open, onOpenChange, onRefresh, onAsk }: {
  spaceId: string;
  memory: Memory | null;
  loading?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRefresh: () => void;
  onAsk?: (text: string) => void;
}) {
  const findings = memory?.findings ?? [];
  const questions = memory?.open_questions ?? [];
  if (!open) {
    return <RailCard title="Space memory" icon={<Brain className="h-5 w-5 text-indigo-deep" />}>
      <p className="text-sm text-muted">Rolling summary, key findings and open questions distilled from your conversations.</p>
      <button type="button" className="btn mt-3 w-full" onClick={() => onOpenChange(true)} aria-expanded={false}><Brain className="h-4 w-4" />Open space memory</button>
    </RailCard>;
  }
  return <RailCard title="Space memory" icon={<Brain className="h-5 w-5 text-indigo-deep" />} actions={<>
    <button type="button" className="btn h-8 w-8 p-0" onClick={onRefresh} aria-label="Refresh space memory" title="Refresh"><RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /></button>
    <button type="button" className="btn h-8 w-8 p-0" onClick={() => onOpenChange(false)} aria-label="Close space memory" title="Close" aria-expanded><X className="h-4 w-4" /></button>
  </>}>
    {!memory && loading ? <div className="skeleton h-40" /> : null}
    {!memory && !loading ? <p className="text-sm text-muted">Space memory is unavailable right now.</p> : null}
    {memory ? <div className="space-y-4">
      <RollingSummary summary={memory.rolling_summary} updatedAt={memory.updated_at} />
      <MemorySection spaceId={spaceId} kind="findings" title="Findings" icon={<Lightbulb className="h-4 w-4 text-amber" />} items={findings} empty="Findings appear after a few grounded answers." onAsk={onAsk} />
      <MemorySection spaceId={spaceId} kind="questions" title="Open questions" icon={<CircleHelp className="h-4 w-4 text-indigo-deep" />} items={questions} empty="No open questions recorded yet." onAsk={onAsk} />
    </div> : null}
  </RailCard>;
}

function RollingSummary({ summary, updatedAt }: { summary?: string | null; updatedAt?: string | null }) {
  const [expanded, setExpanded] = useState(false);
  if (!summary) return <p className="rounded-2xl border border-line bg-paper p-3 text-sm text-muted">No rolling summary yet.</p>;
  return <div className="rounded-2xl border border-line bg-paper p-3">
    <div className="mb-1 flex items-center justify-between text-xs text-muted"><span className="font-semibold uppercase tracking-widest">Summary</span>{updatedAt ? <span>{dateLabel(updatedAt)}</span> : null}</div>
    <div className={cn("text-sm", !expanded && "line-clamp-4")}><Markdown content={summary} /></div>
    <button type="button" className="mt-1 text-xs font-medium text-indigo-deep hover:underline" onClick={() => setExpanded((value) => !value)}>{expanded ? "Show less" : "Read full summary"}</button>
  </div>;
}

function MemorySection({ spaceId, kind, title, icon, items, empty, onAsk }: { spaceId: string; kind: "findings" | "questions"; title: string; icon: ReactNode; items: string[]; empty: string; onAsk?: (text: string) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [resolved, setResolved] = useState<Set<string>>(new Set());
  const trackable = kind === "questions";

  useEffect(() => {
    if (!trackable) return;
    try { setResolved(new Set(JSON.parse(window.localStorage.getItem(resolvedStorageKey(spaceId)) ?? "[]") as string[])); } catch { setResolved(new Set()); }
  }, [spaceId, trackable]);

  const entries = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = items.map((text, index) => ({ text, index, key: memoryKey(text) }))
      .filter((entry) => !needle || entry.text.toLowerCase().includes(needle));
    // Resolved questions sink to the bottom so open work stays in view.
    return trackable ? [...list].sort((a, b) => Number(resolved.has(a.key)) - Number(resolved.has(b.key))) : list;
  }, [filter, items, resolved, trackable]);

  const allOpen = entries.length > 0 && entries.every((entry) => expanded.has(entry.key));
  const openCount = trackable ? items.filter((text) => !resolved.has(memoryKey(text))).length : items.length;

  function toggle(key: string) {
    setExpanded((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }
  function toggleResolved(key: string) {
    setResolved((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { window.localStorage.setItem(resolvedStorageKey(spaceId), JSON.stringify([...next])); } catch { /* storage may be unavailable */ }
      return next;
    });
  }

  return <section aria-label={title}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 font-serif text-lg">{icon}{title}<span className="rounded-full bg-linen px-2 py-0.5 font-sans text-xs text-muted">{trackable ? `${openCount} open` : items.length}</span></h4>
      {items.length > 1 ? <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-deep hover:underline" onClick={() => setExpanded(allOpen ? new Set() : new Set(entries.map((entry) => entry.key)))}>
        {allOpen ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}{allOpen ? "Collapse all" : "Expand all"}
      </button> : null}
    </div>
    {items.length > 5 ? <input className="input mb-2 py-2 text-xs" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filter ${title.toLowerCase()}`} aria-label={`Filter ${title.toLowerCase()}`} /> : null}
    {items.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
    {items.length > 0 && entries.length === 0 ? <p className="text-sm text-muted">No matches.</p> : null}
    <ol className="space-y-2">
      {entries.map((entry) => {
        const isOpen = expanded.has(entry.key);
        const isResolved = trackable && resolved.has(entry.key);
        const expandable = hasMoreDetail(entry.text) || Boolean(onAsk) || trackable;
        return <li key={`${entry.key}-${entry.index}`} className={cn("rounded-2xl border border-line bg-paper transition", isOpen && "border-indigo/30 bg-white", isResolved && "opacity-70")}>
          <button type="button" className="flex w-full items-start gap-2 p-3 text-left text-sm" aria-expanded={isOpen} onClick={() => expandable && toggle(entry.key)}>
            <span className={cn("mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold", isResolved ? "bg-emerald-50 text-emerald-700" : "bg-indigo-soft text-indigo-deep")}>{isResolved ? <CircleCheck className="h-3 w-3" /> : entry.index + 1}</span>
            <span className={cn("flex-1", isResolved && "line-through decoration-muted/60")}>{isOpen ? entry.text : memoryHeadline(entry.text)}</span>
            {expandable ? <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted transition", isOpen && "rotate-180")} /> : null}
          </button>
          {isOpen && (onAsk || trackable) ? <div className="flex flex-wrap gap-2 px-3 pb-3">
            {onAsk ? <button type="button" className="btn h-8 px-3 text-xs" onClick={() => onAsk(kind === "questions" ? entry.text : `Tell me more about this finding: ${entry.text}`)}><MessageSquare className="h-3.5 w-3.5" />{kind === "questions" ? "Ask in chat" : "Discuss in chat"}</button> : null}
            {trackable ? <button type="button" className="btn h-8 px-3 text-xs" onClick={() => toggleResolved(entry.key)}>{isResolved ? <RotateCcw className="h-3.5 w-3.5" /> : <CircleCheck className="h-3.5 w-3.5" />}{isResolved ? "Reopen" : "Mark resolved"}</button> : null}
          </div> : null}
        </li>;
      })}
    </ol>
  </section>;
}
