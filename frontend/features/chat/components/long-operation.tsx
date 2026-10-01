"use client";
import { useEffect, useState } from "react";

export function LongOperation({ startedAt, label }: { startedAt: number; label: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const stages = elapsed < 12 ? ["Retrieving evidence", "Ranking sources"] : elapsed < 35 ? ["Drafting answer", "Checking claims"] : elapsed < 70 ? ["Peer review", "Repairing citations"] : ["Finalizing", "Saving trail"];
  return (
    <div className="rounded-2xl border border-indigo/15 bg-indigo-soft/70 p-4" aria-live="polite">
      <div className="mb-3 flex items-center justify-between text-sm"><span className="font-medium text-indigo-deep">{label}</span><span className="text-muted">{elapsed}s</span></div>
      <div className="progress-sheen relative mb-4 h-2 overflow-hidden rounded-full bg-white" />
      <div className="grid gap-2 sm:grid-cols-2">{stages.map((stage) => <div key={stage} className="rounded-full bg-white/75 px-3 py-2 text-xs text-muted">{stage}</div>)}</div>
    </div>
  );
}
