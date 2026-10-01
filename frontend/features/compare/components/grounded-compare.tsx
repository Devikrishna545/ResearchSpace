"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, Calculator, CircleCheck, FileSearch, History, Library, LoaderCircle, RefreshCw, Share2, Sparkles, Trash2, X } from "lucide-react";
import { api, ApiError, asList } from "@/lib/api/client";
import { BASIS_LABELS, findingSources, isTerminalJob, JOB_PHASES, KIND_LABELS, NOVELTY_LABELS, phaseIndex, REPORT_SECTIONS, sourceLocation, statusMeta } from "@/features/compare/grounded-report";
import { allSelected, toggleAll, toggleOne } from "@/lib/utils/selection";
import type { CompareJob, ComparisonSummary, CorpusResponse, EvidenceFactDTO, GroundedFinding, GroundedReport, GroundedTier, Pin, ReaderTarget, SourceArtifact } from "@/lib/types";
import { cn, dateLabel, shortId } from "@/lib/utils";
import { SharePreview, type ShareItem } from "@/features/notes/components/share-preview";
import { ModuleLayout, PanelHeader, RailCard, SelectAllToggle } from "@/components/ui/module-layout";

const POLL_MS = 1500;
const TONES = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  indigo: "border-indigo/20 bg-indigo-soft text-indigo-deep",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
  amber: "border-amber/30 bg-amber/10 text-ink",
  muted: "border-line bg-linen text-muted",
} as const;

function errorText(err: unknown, fallback: string) {
  return err instanceof ApiError || err instanceof Error ? err.message : fallback;
}

export function ComparePanel({ spaceId, pins, memorySlot, onOpenReader }: { spaceId: string; pins: Pin[]; memorySlot: ReactNode; onOpenReader: (target: ReaderTarget) => void }) {
  const [selected, setSelected] = useState<string[]>(pins.slice(0, 2).map((p) => p.id));
  const [refresh, setRefresh] = useState(false);
  const [checkNovelty, setCheckNovelty] = useState(false);
  const [job, setJob] = useState<CompareJob | null>(null);
  const [report, setReport] = useState<GroundedReport | null>(null);
  const [previous, setPrevious] = useState<ComparisonSummary[]>([]);
  const [tier, setTier] = useState<GroundedTier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const pinIds = pins.map((pin) => pin.id);
  const chosen = selected.filter((id) => pinIds.includes(id));
  const running = Boolean(job && !isTerminalJob(job));

  const loadPrevious = useCallback(() => api.comparisons(spaceId).then((r) => setPrevious(asList(r))).catch(() => setPrevious([])), [spaceId]);
  const openReport = useCallback(async (reportId: string) => {
    setError(null);
    try { setReport(await api.comparison(reportId)); } catch (err) { setError(errorText(err, "Unable to open the report.")); }
  }, []);

  useEffect(() => {
    void loadPrevious();
    api.groundedTiers().then((info) => setTier(info.tiers.find((t) => t.tier === info.active) ?? null)).catch(() => setTier(null));
    // Resume a job that is still running (for example after a page reload).
    api.compareJobs(spaceId).then((jobs) => { const active = jobs.find((item) => !isTerminalJob(item)); if (active) setJob(active); }).catch(() => undefined);
  }, [spaceId, loadPrevious]);

  useEffect(() => {
    if (!job || isTerminalJob(job)) return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.compareJob(job.id);
        setError(null);
        setJob(next);
        if (isTerminalJob(next)) {
          void loadPrevious();
          if (next.report_id) void openReport(next.report_id);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setError("The comparison job no longer exists (its space may have been deleted).");
          setJob(null);
          return;
        }
        // Transient failure: keep polling; the job continues on the server.
        setError(errorText(err, "Lost contact with the comparison job; retrying…"));
        setPollTick((tick) => tick + 1);
      }
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [job, pollTick, loadPrevious, openReport]);

  async function run() {
    if (chosen.length < 2 || running) return;
    setError(null);
    setReport(null);
    try { setJob(await api.startCompareJob(spaceId, { paper_ids: chosen, refresh, check_novelty: checkNovelty })); }
    catch (err) { setError(errorText(err, "Unable to start the comparison.")); }
  }

  async function cancel() {
    if (!job) return;
    try { setJob(await api.cancelCompareJob(job.id)); } catch (err) { setError(errorText(err, "Unable to cancel.")); }
  }

  return <ModuleLayout
    header={<PanelHeader eyebrow="Synthesis" title="Compare pinned papers" text="Evidence-grounded comparison: typed facts are extracted per paper with exact page provenance, validated, compared in code where possible, and withheld when the evidence is inadequate. Runs in the background; you can leave this tab." />}
    main={<div className="panel p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SelectAllToggle checked={allSelected(chosen, pinIds)} indeterminate={chosen.length > 0} disabled={!pins.length || running} onToggle={() => setSelected(toggleAll(chosen, pinIds))} />
        <span className="text-sm text-muted">{chosen.length} of {pins.length} selected{chosen.length < 2 ? " · pick at least 2" : ""}</span>
      </div>
      {pins.length === 0 ? <p className="text-sm text-muted">Pin papers in the Library to compare them.</p> : null}
      <div className="grid gap-3 md:grid-cols-2">{pins.map((paper) => <label key={paper.id} className={cn("flex items-start gap-3 rounded-2xl border border-line bg-paper p-3 transition", chosen.includes(paper.id) && "border-indigo/40 bg-indigo-soft/40")}><input type="checkbox" className="mt-1" disabled={running} checked={chosen.includes(paper.id)} onChange={(e) => setSelected(toggleOne(chosen, paper.id, e.target.checked))} /><span><strong className="block">{paper.title}</strong><small className="text-muted">{paper.year ?? paper.venue ?? shortId(paper.id)}</small></span></label>)}</div>
      <div className="mt-4 flex flex-col gap-2 text-sm text-muted">
        <label className="flex items-center gap-2"><input type="checkbox" disabled={running} checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />Rebuild evidence from the PDFs (slower; use after re-uploading a paper)</label>
        <label className="flex items-center gap-2"><input type="checkbox" disabled={running} checked={checkNovelty} onChange={(e) => setCheckNovelty(e.target.checked)} />Check candidate gaps against the literature corpus (novelty candidates)</label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={chosen.length < 2 || running} onClick={() => void run()}><Sparkles className="h-4 w-4" />Run grounded comparison</button>
        {running ? <button className="btn" disabled={job?.cancel_requested} onClick={() => void cancel()}><X className="h-4 w-4" />{job?.cancel_requested ? "Cancelling…" : "Cancel"}</button> : null}
      </div>
      {error ? <p role="alert" className="mt-3 rounded-2xl border border-rose/20 bg-rose/5 p-3 text-sm text-rose">{error}</p> : null}
    </div>}
    aside={<>
      <RailCard title="Previous reports" icon={<History className="h-5 w-5 text-indigo-deep" />}>
        {previous.length === 0 ? <p className="text-sm text-muted">Reports you run appear here.</p> : <div className="max-h-80 space-y-2 overflow-y-auto pr-1">{previous.map((item) => <button key={item.id} className={cn("flex w-full items-center justify-between gap-2 rounded-2xl border border-line bg-paper p-3 text-left text-sm hover:border-indigo/40", report?.id === item.id && "border-indigo/40 bg-indigo-soft/40")} onClick={() => void openReport(item.id)}><span>{dateLabel(item.generated_at)} · {item.paper_ids.length} papers</span><span className="text-xs text-muted">Open</span></button>)}</div>}
      </RailCard>
      {tier ? <RailCard title="Model tier" icon={<Calculator className="h-5 w-5 text-indigo-deep" />}>
        <p className="text-sm font-medium capitalize">{tier.tier} · {tier.text_model}</p>
        <p className="mt-1 text-xs text-muted">Vision {tier.vision_model} · retrieval {tier.embed_model}</p>
        <p className="mt-2 text-sm text-muted">{tier.capability_note}</p>
        <p className="mt-2 text-sm text-amber">{tier.limitation_note}</p>
      </RailCard> : null}
      <CorpusCard pins={pins} />
      {memorySlot}
    </>}
    footer={<>{job && (running || job.state === "failed" || job.state === "cancelled" || job.warnings.length) ? <JobProgress job={job} /> : null}{report ? <GroundedReportView report={report} onOpenReader={onOpenReader} /> : null}</>} />;
}

function JobProgress({ job }: { job: CompareJob }) {
  const current = phaseIndex(job.state);
  const novelty = Boolean(job.params?.check_novelty);
  const phases = JOB_PHASES.filter((phase) => novelty || phase.id !== "checking_novelty_optional");
  const recent = job.phase_log.slice(-6).reverse();
  const done = isTerminalJob(job);
  return <section className="panel p-5" aria-live="polite">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h3 className="flex items-center gap-2 font-serif text-2xl">{done ? null : <LoaderCircle className="h-5 w-5 animate-spin text-indigo-deep" />}Comparison job · {job.state.replace(/_/g, " ")}</h3>
      <span className="text-sm text-muted">{Math.round(job.progress * 100)}%</span>
    </div>
    <div className="mb-4 h-2 overflow-hidden rounded-full bg-linen"><div className="h-full rounded-full bg-indigo transition-all" style={{ width: `${Math.round(job.progress * 100)}%` }} /></div>
    <ol className="mb-4 flex flex-wrap gap-2 text-xs">{phases.map((phase) => { const index = JOB_PHASES.findIndex((p) => p.id === phase.id); return <li key={phase.id} className={cn("rounded-full border px-3 py-1", index < current ? "border-emerald-200 bg-emerald-50 text-emerald-800" : index === current && !done ? "border-indigo/30 bg-indigo-soft text-indigo-deep" : "border-line text-muted")}>{phase.label}</li>; })}</ol>
    {job.pending_sections.length ? <p className="mb-3 text-sm text-muted">Still pending: {job.pending_sections.join(", ")}.</p> : null}
    {job.error ? <p role="alert" className="mb-3 rounded-2xl border border-rose/20 bg-rose/5 p-3 text-sm text-rose">{job.error}</p> : null}
    {job.warnings.length ? <ul className="mb-3 space-y-1 rounded-2xl border border-amber/20 bg-amber/10 p-3 text-sm">{job.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber" />{w}</li>)}</ul> : null}
    <ul className="space-y-1 text-xs text-muted">{recent.map((entry, index) => <li key={`${entry.at}-${index}`}>{new Date(entry.at).toLocaleTimeString()} · {entry.message}</li>)}</ul>
  </section>;
}

function StatusBadge({ status }: { status: string }) {
  const meta = statusMeta(status);
  return <span title={meta.basis} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium", TONES[meta.tone])}>{meta.tone === "emerald" || meta.tone === "indigo" ? <CircleCheck className="h-3.5 w-3.5" /> : null}{meta.label}</span>;
}

function GroundedReportView({ report, onOpenReader }: { report: GroundedReport; onOpenReader: (target: ReaderTarget) => void }) {
  const [source, setSource] = useState<{ artifact: SourceArtifact; quote?: string } | null>(null);
  const [sharing, setSharing] = useState<ShareItem | null>(null);
  const openSource = useCallback((sourceId: string | null | undefined, quote?: string) => {
    const artifact = sourceId ? report.evidence_appendix[sourceId] : undefined;
    if (artifact) setSource({ artifact, quote });
  }, [report.evidence_appendix]);
  const factsById = useMemo(() => {
    const map = new Map<string, EvidenceFactDTO>();
    Object.values(report.evidence_ledger).flat().forEach((fact) => map.set(fact.fact_id, fact));
    return map;
  }, [report.evidence_ledger]);
  const labels = report.papers.map((paper) => paper.label);

  function share(finding: GroundedFinding, kind: (typeof REPORT_SECTIONS)[number]["shareKind"], index: number) {
    const titles = finding.paper_ids.map((id) => report.papers.find((p) => p.paper_id === id)?.title).filter((t): t is string => Boolean(t));
    const caveat = finding.evidence_status === "PARTIALLY_SUPPORTED" || finding.basis === "interpretation" || finding.kind === "candidate_gap"
      ? "This is a candidate or interpretive finding, not a verified conclusion. Keep its evidence label when sharing." : undefined;
    setSharing({ id: `${report.id}-${finding.finding_id}`, source: { type: "finding", id: report.id, kind, index }, kind: KIND_LABELS[finding.kind] ?? finding.kind,
      text: `${finding.statement} [${statusMeta(finding.evidence_status).label}]`, citation: titles.join("; ") || undefined, warning: caveat });
  }

  return <article className="panel space-y-8 overflow-hidden p-5">
    <header className="space-y-3">
      <div className="flex flex-wrap items-center gap-3"><h3 className="font-serif text-3xl">Grounded comparison report</h3><span className="text-sm text-muted">{dateLabel(report.generated_at)} · {report.tier?.tier} tier · {report.tier?.text_model}</span></div>
      <p className="rounded-2xl border border-line bg-linen p-3 text-sm text-muted">{report.release_gate}</p>
      {report.stale_warning ? <p role="status" className="rounded-2xl border border-amber/30 bg-amber/10 p-3 text-sm">{report.stale_warning}</p> : null}
      {report.warnings.length ? <ul className="space-y-1 rounded-2xl border border-amber/20 bg-amber/10 p-3 text-sm">{report.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
      <div className="flex flex-wrap gap-2">{Object.keys(report.status_legend ?? {}).map((status) => <StatusBadge key={status} status={status} />)}</div>
    </header>

    <ReportSection title="Paper summaries" subtitle="Built only from validated, page-linked facts; nothing here comes from a generated profile.">
      <div className="grid gap-3 md:grid-cols-2">{report.papers.map((paper) => <div key={paper.paper_id} className="rounded-2xl border border-line bg-paper p-4 text-sm">
        <p className="font-medium">{paper.label} · {paper.title}</p>
        <p className="mt-1 text-xs text-muted">Evidence build v{paper.build.version} · {paper.build.text_source.replace(/_/g, " ")} · {paper.build.page_count || "?"} pages{paper.build.scanned ? " · scanned (OCR)" : ""} · {paper.fact_counts.validated} validated facts</p>
        {(["research_question", "method", "dataset", "metric"] as const).map((type) => <div key={type} className="mt-2"><span className="text-xs uppercase tracking-wide text-muted">{type.replace("_", " ")}</span>
          {paper.summary[type]?.length ? <ul>{paper.summary[type].map((item) => { const fact = factsById.get(item.fact_id); return <li key={item.fact_id}><FactLink label={item.value} page={item.page} onClick={() => openSource(fact?.source_ids[0], fact?.quote)} /></li>; })}</ul> : <p className="italic text-muted">Insufficient evidence</p>}
        </div>)}
      </div>)}</div>
    </ReportSection>

    <ReportSection title="Evidence ledger" subtitle="Every validated fact with its verbatim quote and page. Rejected or uncertain extractions stay in the audit record and are never compared.">
      {report.papers.map((paper) => <EvidenceLedgerBlock key={paper.paper_id} title={`${paper.label} · ${paper.title}`} facts={report.evidence_ledger[paper.paper_id] ?? []} audit={report.audit_record[paper.paper_id] ?? []} onOpen={(fact) => openSource(fact.source_ids[0], fact.quote)} />)}
    </ReportSection>

    <ReportSection title="Deterministic comparison table" subtitle="Validated values per paper. Empty cells say why rather than being filled in.">
      <div className="overflow-x-auto rounded-2xl border border-line"><table className="min-w-full divide-y divide-line text-sm"><thead className="bg-linen"><tr><th className="px-4 py-3 text-left">Dimension</th>{labels.map((label) => <th key={label} className="min-w-56 px-4 py-3 text-left">{label} · {report.paper_labels[label]}</th>)}</tr></thead>
        <tbody className="divide-y divide-line bg-white/70">{report.deterministic_table.map((row) => <tr key={row.dimension}><th className="px-4 py-3 text-left align-top font-medium">{row.label}</th>{labels.map((label) => { const cell = row.cells[label]; return <td key={label} className="px-4 py-3 align-top">
          {cell?.status === "evidenced" ? <ul className="space-y-1">{cell.values.map((v) => <li key={v.fact_id}><FactLink label={v.value} page={v.page} onClick={() => openSource(v.source_id, factsById.get(v.fact_id)?.quote)} /></li>)}</ul>
            : cell?.status === "extraction_failed" ? <span className="text-amber" title={cell.note}>Extraction failed (not evidence of absence)</span>
            : <span className="italic text-muted">Insufficient evidence</span>}
        </td>; })}</tr>)}</tbody></table></div>
    </ReportSection>

    {REPORT_SECTIONS.map((section) => { const items = report.sections[section.key] ?? []; return <ReportSection key={section.key} title={section.title}>
      {items.length ? <div className="grid gap-3 lg:grid-cols-2">{items.map((finding, index) => <FindingCard key={finding.finding_id} finding={finding} report={report} factsById={factsById} onOpenSource={openSource} onShare={() => share(finding, section.shareKind, index)} />)}</div>
        : <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">{section.key === "candidate_gaps" ? report.candidate_gaps_empty_reason ?? "No candidate gaps." : "Insufficient evidence: no finding in this section survived validation and verification."}</p>}
    </ReportSection>; })}

    <ReportSection title="Novelty assessment" subtitle="Two papers cannot establish novelty. Labels are relative to the searched corpus only.">
      {report.novelty?.ran && report.novelty.coverage ? <div className="space-y-2 text-sm">
        <p>Corpus searched: {report.novelty.coverage.size} items{report.novelty.coverage.year_range ? `, ${report.novelty.coverage.year_range[0]}–${report.novelty.coverage.year_range[1]}` : ""}{Object.keys(report.novelty.coverage.fields).length ? `, fields: ${Object.keys(report.novelty.coverage.fields).join(", ")}` : ""}. Permissions: {Object.entries(report.novelty.coverage.permissions).map(([k, v]) => `${k.replace(/_/g, " ")} (${v})`).join(", ") || "none"}.</p>
        {report.novelty.status === "insufficient_literature_coverage" ? <p className="text-amber">The corpus is too small for a meaningful check; every gap is labelled “Insufficient literature coverage”.</p> : null}
        <ul className="list-disc pl-5 text-muted">{report.novelty.coverage.search_limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </div> : <p className="text-sm text-muted">{NOVELTY_LABELS.novelty_not_assessed}. {report.novelty?.reason}</p>}
    </ReportSection>

    <ReportSection title="Limitations and coverage" subtitle="What the evidence could not cover, and what was withheld.">
      <div className="space-y-3 text-sm">
        {report.papers.map((paper) => { const flags = report.coverage.papers[paper.paper_id]?.quality_flags ?? []; return flags.length ? <p key={paper.paper_id}><strong>{paper.label}</strong> extraction flags: {flags.join(", ")}</p> : null; })}
        {report.coverage.insufficient.length ? <ul className="list-disc pl-5 text-muted">{report.coverage.insufficient.map((f) => <li key={f.finding_id}>{f.statement}</li>)}</ul> : null}
        <details className="rounded-2xl border border-line p-3"><summary className="cursor-pointer">{report.withheld_count} finding{report.withheld_count === 1 ? "" : "s"} withheld (unsupported or insufficient)</summary>
          <ul className="mt-2 space-y-2">{report.withheld.map((f) => <li key={f.finding_id} className="text-muted"><StatusBadge status={f.evidence_status} /> {f.statement}{f.reason ? ` — ${f.reason}` : ""}</li>)}</ul>
        </details>
      </div>
    </ReportSection>

    <ReportSection title="Evidence appendix" subtitle="Every source span cited above.">
      <details className="rounded-2xl border border-line p-3"><summary className="cursor-pointer text-sm">{Object.keys(report.evidence_appendix).length} source spans</summary>
        <ul className="mt-2 space-y-2 text-sm">{Object.values(report.evidence_appendix).map((a) => <li key={a.source_id}><button type="button" className="text-left text-indigo-deep hover:underline" onClick={() => setSource({ artifact: a })}>{report.papers.find((p) => p.paper_id === a.paper_id)?.label} · {sourceLocation(a)}</button><span className="text-muted"> — {a.text.slice(0, 140)}{a.text.length > 140 ? "…" : ""}</span></li>)}</ul>
      </details>
    </ReportSection>

    {source ? <EvidenceDrawer report={report} artifact={source.artifact} quote={source.quote} onClose={() => setSource(null)} onOpenReader={(target) => { setSource(null); onOpenReader(target); }} /> : null}
    {sharing ? <SharePreview key={sharing.id} item={sharing} onClose={() => setSharing(null)} /> : null}
  </article>;
}

function ReportSection({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <section><h4 className="font-serif text-2xl">{title}</h4>{subtitle ? <p className="mb-3 mt-1 text-sm text-muted">{subtitle}</p> : <div className="mb-3" />}{children}</section>;
}

function FactLink({ label, page, onClick }: { label: string; page?: number | null; onClick: () => void }) {
  return <button type="button" className="text-left text-indigo-deep hover:underline" onClick={onClick}>{label}<span className="ml-1 text-xs text-muted">{page ? `p. ${page}` : "page ?"}</span></button>;
}

function FindingCard({ finding, report, factsById, onOpenSource, onShare }: { finding: GroundedFinding; report: GroundedReport; factsById: Map<string, EvidenceFactDTO>; onOpenSource: (sourceId: string, quote?: string) => void; onShare: () => void }) {
  const sources = findingSources(report, finding);
  const quoteFor = (sourceId: string) => finding.fact_ids.map((id) => factsById.get(id)).find((fact) => fact?.source_ids.includes(sourceId))?.quote;
  return <div className={cn("rounded-2xl border p-4 text-sm", finding.display_status === "shown_with_caveat" ? "border-amber/30 bg-amber/5" : "border-line bg-paper")}>
    <div className="mb-2 flex flex-wrap items-center gap-2"><span className="text-xs font-semibold uppercase tracking-wide text-muted">{KIND_LABELS[finding.kind] ?? finding.kind}</span><StatusBadge status={finding.evidence_status} /><span className="text-xs text-muted">{BASIS_LABELS[finding.basis] ?? finding.basis}</span>{finding.category ? <span className="text-xs text-muted">· {finding.category.replace(/_/g, " ")}</span> : null}</div>
    <p className="whitespace-pre-wrap">{finding.statement}</p>
    {finding.reason ? <p className="mt-2 text-xs text-amber">{finding.reason}</p> : null}
    {finding.coverage_note ? <p className="mt-2 text-xs text-muted">{finding.coverage_note}</p> : null}
    {finding.novelty?.label ? <p className="mt-2 text-xs"><span className="rounded-full bg-linen px-2 py-0.5">{NOVELTY_LABELS[finding.novelty.label] ?? finding.novelty.label}</span>{finding.novelty.reason ? <span className="text-muted"> {finding.novelty.reason}</span> : null}</p> : null}
    <div className="mt-3 flex flex-wrap gap-2">{sources.map((s) => <button key={s.source_id} type="button" className="rounded-full border border-line bg-white px-2.5 py-1 text-xs text-indigo-deep hover:border-indigo/40" onClick={() => onOpenSource(s.source_id, quoteFor(s.source_id))}><FileSearch className="mr-1 inline h-3.5 w-3.5" />{report.papers.find((p) => p.paper_id === s.paper_id)?.label} · {sourceLocation(s)}</button>)}</div>
    <button type="button" className="btn mt-3 h-9 px-3" onClick={onShare}><Share2 className="h-4 w-4" />Share this finding</button>
  </div>;
}

function EvidenceLedgerBlock({ title, facts, audit, onOpen }: { title: string; facts: EvidenceFactDTO[]; audit: EvidenceFactDTO[]; onOpen: (fact: EvidenceFactDTO) => void }) {
  const grouped = facts.reduce<Record<string, EvidenceFactDTO[]>>((acc, fact) => { (acc[fact.label] ??= []).push(fact); return acc; }, {});
  return <details className="mb-2 rounded-2xl border border-line bg-paper p-3">
    <summary className="cursor-pointer text-sm font-medium">{title} · {facts.length} validated facts</summary>
    <div className="mt-3 space-y-3 text-sm">{Object.entries(grouped).map(([label, items]) => <div key={label}><p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <ul className="space-y-1">{items.map((fact) => <li key={fact.fact_id}><button type="button" className="text-left hover:underline" onClick={() => onOpen(fact)}><strong>{fact.value}</strong> <span className="text-muted">— “{fact.quote}” ({fact.page ? `p. ${fact.page}` : "page ?"}{fact.section ? `, ${fact.section}` : ""})</span></button></li>)}</ul></div>)}
      {facts.length === 0 ? <p className="italic text-muted">Insufficient evidence: no facts passed validation.</p> : null}
      {audit.length ? <details className="rounded-xl border border-dashed border-line p-2"><summary className="cursor-pointer text-xs text-muted">Audit record: {audit.length} rejected or uncertain extractions</summary>
        <ul className="mt-2 space-y-1 text-xs text-muted">{audit.map((fact) => <li key={fact.fact_id}>{fact.label}: “{fact.value}” — {fact.extraction_status} (provenance {fact.provenance_validation}, type {fact.type_validation}, ownership {fact.ownership_validation}, dimension {fact.dimension_validation})</li>)}</ul></details> : null}
    </div>
  </details>;
}

function EvidenceDrawer({ report, artifact, quote, onClose, onOpenReader }: { report: GroundedReport; artifact: SourceArtifact; quote?: string; onClose: () => void; onOpenReader: (target: ReaderTarget) => void }) {
  const paper = report.papers.find((p) => p.paper_id === artifact.paper_id);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);
  const visual = artifact.quality_flags.includes("visual_extraction") || artifact.extraction_status === "candidate" || artifact.extraction_status === "ocr_candidate";
  return <div className="fixed inset-0 z-50 flex justify-end bg-ink/20 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="evidence-heading" onClick={onClose}>
    <div className="h-full w-full max-w-2xl overflow-y-auto bg-paper p-6 shadow-card" onClick={(e) => e.stopPropagation()}>
      <div className="mb-4 flex items-start justify-between gap-3"><div><p className="eyebrow">Source evidence</p><h2 id="evidence-heading" className="font-serif text-2xl">{paper ? `${paper.label} · ${paper.title}` : artifact.paper_id}</h2><p className="mt-1 text-sm text-muted">{sourceLocation(artifact)} · {artifact.kind}</p></div><button type="button" className="btn h-10 w-10 shrink-0 p-0" onClick={onClose} aria-label="Close evidence"><X className="h-4 w-4" /></button></div>
      {visual ? <p className="mb-3 rounded-2xl border border-amber/30 bg-amber/10 p-3 text-sm">Extracted by the vision model ({artifact.extraction_status.replace(/_/g, " ")}); check it against the rendered page before relying on it.</p> : null}
      {quote ? <blockquote className="mb-4 rounded-2xl border-l-4 border-amber bg-amber/10 p-3 font-serif">“{quote}”</blockquote> : null}
      {artifact.caption ? <p className="mb-2 text-sm font-medium">{artifact.caption}</p> : null}
      {artifact.cells?.length ? <div className="mb-4 overflow-x-auto rounded-2xl border border-line"><table className="min-w-full divide-y divide-line text-sm"><tbody>{artifact.cells.map((row, r) => <tr key={r} className={r === 0 ? "bg-linen font-medium" : ""}>{row.map((cell, c) => <td key={c} className="px-3 py-2">{cell}</td>)}</tr>)}</tbody></table></div> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- authenticated API image, not a static asset */}
      {artifact.has_image ? <img className="mb-4 w-full rounded-2xl border border-line" src={api.artifactImageUrl(artifact.source_id)} alt={`Rendered ${artifact.label ?? "page"} ${artifact.page ?? ""}`} /> : null}
      {!artifact.cells?.length ? <p className="whitespace-pre-wrap font-serif leading-7">{artifact.text}{artifact.truncated ? "…" : ""}</p> : null}
      {artifact.quality_flags.length ? <p className="mt-3 text-xs text-muted">Quality flags: {artifact.quality_flags.join(", ")}</p> : null}
      <button type="button" className="btn btn-primary mt-5" onClick={() => onOpenReader({ paperId: artifact.paper_id, quote: quote ?? artifact.text.slice(0, 160), page: artifact.page ?? null })}><BookOpen className="h-4 w-4" />Open in paper reader</button>
    </div>
  </div>;
}

function CorpusCard({ pins }: { pins: Pin[] }) {
  const [corpus, setCorpus] = useState<CorpusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState("user_library");
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => api.corpus().then(setCorpus).catch(() => setCorpus(null)), []);
  useEffect(() => { void load(); }, [load]);
  async function addPins() {
    setBusy(true);
    setMessage(null);
    try { const result = await api.addCorpusPapers(pins.map((p) => p.id), permission); setMessage(`Added ${result.added}; ${result.skipped_duplicates} already present.`); await load(); }
    catch (err) { setMessage(errorText(err, "Unable to add papers.")); } finally { setBusy(false); }
  }
  return <RailCard title="Literature corpus" icon={<Library className="h-5 w-5 text-indigo-deep" />}>
    <p className="text-sm text-muted">Novelty checks search only this authorized corpus. {corpus ? `${corpus.coverage.size} items${corpus.coverage.year_range ? `, ${corpus.coverage.year_range[0]}–${corpus.coverage.year_range[1]}` : ""}.` : ""}</p>
    <label className="mt-2 block text-xs text-muted">Permission for added papers
      <select className="input mt-1 h-9 text-sm" value={permission} onChange={(e) => setPermission(e.target.value)}>
        <option value="user_library">My library (my own copies)</option><option value="user_upload">My uploads</option><option value="university_licensed">University-licensed</option><option value="open_access">Open access</option><option value="metadata_only">Metadata only</option>
      </select></label>
    <button type="button" className="btn mt-2 w-full" disabled={busy || !pins.length} onClick={() => void addPins()}>{busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}Add this space&apos;s pinned papers</button>
    {message ? <p className="mt-2 text-xs text-muted">{message}</p> : null}
    {corpus?.items.length ? <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">{corpus.items.map((item) => <li key={item.id} className="flex items-center justify-between gap-2"><span className="truncate" title={item.title}>{item.title}</span><button type="button" className="shrink-0 text-rose" aria-label={`Remove ${item.title} from corpus`} onClick={async () => { await api.removeCorpusItem(item.id); await load(); }}><Trash2 className="h-3.5 w-3.5" /></button></li>)}</ul> : null}
  </RailCard>;
}
