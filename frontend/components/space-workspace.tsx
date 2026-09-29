"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Check, ChevronDown, ExternalLink, FileText, Globe, GraduationCap, Library, MessageSquare, PanelRightClose, PanelRightOpen, Plus, RefreshCw, Search, Send, Share2, Sparkles, Trash2, X } from "lucide-react";
import { api, asList, ApiError } from "@/lib/api";
import { mapCitationOccurrences } from "@/lib/citation-mapping";
import type { ChatResponse, Citation, ComparisonReport, ComparisonSummary, ContentHit, DomainTag, IngestJob, JsonValue, Memory, Note, PaperContent, PaperContentChunk, Pin, SearchResult, SourceHealth, SpaceDetail, Turn, VerificationTrail } from "@/lib/types";
import { cn, dateLabel, isTerminalStatus, shortId, textFromJson } from "@/lib/utils";
import { Markdown } from "./markdown";
import { LongOperation } from "./long-operation";
import { ConfidenceBadge } from "./confidence-badge";
import { SharePreview, type ShareItem } from "./share-preview";
import { PdfUpload } from "./pdf-upload";

type Tab = "chat" | "library" | "compare" | "notes";
type ReaderTarget = { paperId: string; noteId?: string };
const tabs: Array<{ id: Tab; label: string; icon: typeof MessageSquare }> = [
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "library", label: "Library", icon: Library },
  { id: "compare", label: "Compare", icon: BookOpen },
  { id: "notes", label: "Notes", icon: FileText }
];

export function SpaceWorkspace({ spaceId }: { spaceId: string }) {
  const [space, setSpace] = useState<SpaceDetail | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("chat");
  const [rightRail, setRightRail] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readerTarget, setReaderTarget] = useState<ReaderTarget | null>(null);

  const refreshSpace = useCallback(async () => {
    const value = await api.space(spaceId);
    setSpace(value);
  }, [spaceId]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [spaceValue, memoryValue] = await Promise.all([api.space(spaceId), api.memory(spaceId).catch(() => null)]);
        setSpace(spaceValue);
        setMemory(memoryValue);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Unable to load this research space.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [spaceId]);

  if (loading) return <WorkspaceShellSkeleton />;
  if (error || !space) return <main className="mx-auto max-w-3xl p-8"><div className="panel p-8"><Link className="btn mb-5" href="/"><ArrowLeft className="h-4 w-4" />Dashboard</Link><h1 className="font-serif text-3xl">Unable to open space</h1><p className="mt-3 text-muted">{error ?? "The space was not found."}</p></div></main>;

  return (
    <div className="flex min-h-screen bg-transparent">
      <CommandPalette spaceId={spaceId} />
      <aside className="sticky top-0 hidden h-screen w-80 shrink-0 border-r border-line/80 bg-paper/80 p-5 backdrop-blur lg:block">
        <Link className="mb-6 inline-flex items-center gap-2 text-sm text-muted hover:text-indigo-deep" href="/"><ArrowLeft className="h-4 w-4" />Dashboard</Link>
        <h1 className="font-serif text-3xl leading-tight text-ink">{space.name}</h1>
        <p className="mt-2 text-sm text-muted">{space.pins.length} pinned papers</p>
        <nav className="mt-8 space-y-2" aria-label="Space navigation">
          {tabs.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} className={cn("flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm transition", activeTab === item.id ? "bg-indigo text-white shadow-card" : "hover:bg-white")} onClick={() => setActiveTab(item.id)}><Icon className="h-4 w-4" />{item.label}</button>;
          })}
        </nav>
        <PinnedPapers pins={space.pins} onOpen={(paperId) => setReaderTarget({ paperId })} onUnpin={async (paperId) => { await api.unpinPaper(spaceId, paperId); await refreshSpace(); }} />
      </aside>

      <main className="min-w-0 flex-1 p-4 md:p-8">
        <div className="mb-5 flex items-center gap-3 lg:hidden">
          <Link className="btn shrink-0" href="/" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
          <nav className="-mx-1 flex flex-1 gap-1 overflow-x-auto px-1 pb-1" aria-label="Space navigation">
            {tabs.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  aria-current={activeTab === item.id ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm transition",
                    activeTab === item.id
                      ? "border-transparent bg-indigo text-white shadow-card"
                      : "border-line bg-paper text-muted hover:text-ink"
                  )}
                  onClick={() => setActiveTab(item.id)}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
        <h1 className="mb-4 font-serif text-2xl leading-tight text-ink lg:hidden">{space.name}</h1>
        <div className="mx-auto max-w-5xl">
          {activeTab === "chat" ? <ChatPanel spaceId={spaceId} pins={space.pins} openReader={(paperId) => setReaderTarget({ paperId })} /> : null}
          {activeTab === "library" ? <LibraryPanel spaceId={spaceId} pins={space.pins} refreshSpace={refreshSpace} openReader={(paperId) => setReaderTarget({ paperId })} /> : null}
          {activeTab === "compare" ? <ComparePanel spaceId={spaceId} pins={space.pins} /> : null}
          {activeTab === "notes" ? <NotesPanel spaceId={spaceId} pins={space.pins} openReader={(paperId, noteId) => setReaderTarget({ paperId, noteId })} /> : null}
        </div>
      </main>

      <aside className={cn("hidden border-l border-line/80 bg-white/55 backdrop-blur xl:block", rightRail ? "w-96" : "w-16")}>
        <button className="m-4 btn h-10 w-10 p-0" onClick={() => setRightRail((value) => !value)} aria-label="Toggle memory panel">{rightRail ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}</button>
        {rightRail ? <MemoryPanel memory={memory} /> : null}
      </aside>
      {readerTarget ? <PaperReader spaceId={spaceId} target={readerTarget} onClose={() => setReaderTarget(null)} /> : null}
    </div>
  );
}

function PinnedPapers({ pins, onUnpin, onOpen }: { pins: Pin[]; onUnpin: (paperId: string) => Promise<void>; onOpen?: (paperId: string) => void }) {
  return <section className="mt-8"><h2 className="eyebrow mb-3">Pinned papers</h2><div className="space-y-3">{pins.length === 0 ? <p className="text-sm text-muted">Search the library to pin papers into this space.</p> : pins.map((paper) => <div key={paper.id} className="rounded-2xl border border-line bg-white/70 p-3"><button className="line-clamp-2 text-left text-sm font-medium hover:text-indigo-deep" onClick={() => onOpen?.(paper.id)}>{paper.title}</button><div className="mt-2 flex items-center justify-between text-xs text-muted"><span>{paper.year ?? paper.venue ?? "Paper"}</span><button className="hover:text-rose" onClick={() => void onUnpin(paper.id)} aria-label={`Unpin ${paper.title}`}><Trash2 className="h-4 w-4" /></button></div></div>)}</div></section>;
}

function MemoryPanel({ memory }: { memory: Memory | null }) {
  return <div className="px-5 pb-8"><p className="eyebrow mb-3">Space memory</p>{!memory ? <div className="skeleton h-48" /> : <div className="space-y-5"><div className="panel p-4"><Markdown content={memory.rolling_summary || "No rolling summary yet."} /></div><MemoryList title="Findings" items={memory.findings ?? []} /><MemoryList title="Open questions" items={memory.open_questions ?? []} /></div>}</div>;
}
function MemoryList({ title, items }: { title: string; items: string[] }) { return <div><h3 className="mb-2 font-serif text-xl">{title}</h3><div className="space-y-2">{items.length ? items.map((item) => <p key={item} className="rounded-2xl border border-line bg-paper p-3 text-sm text-muted">{item}</p>) : <p className="text-sm text-muted">Nothing recorded yet.</p>}</div></div>; }

function ChatPanel({ spaceId, pins, openReader }: { spaceId: string; pins: Pin[]; openReader: (paperId: string) => void }) {
  const paperTitles = new Map(pins.map((pin) => [pin.id, pin.title]));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [lastMeta, setLastMeta] = useState<Record<string, ChatResponse>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.turns(spaceId).then((r) => setTurns(asList(r))).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load turns.")); }, [spaceId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || pendingSince) return;
    setQuestion("");
    setError(null);
    setPendingSince(Date.now());
    const optimistic: Turn = { id: `local-${Date.now()}`, role: "user", content: trimmed, created_at: new Date().toISOString(), citations: [] };
    setTurns((prev) => [...prev, optimistic]);
    try {
      const response = await api.chat(spaceId, trimmed);
      const assistant: Turn = { id: response.turn_id, role: "assistant", content: response.answer, citations: response.citations, created_at: new Date().toISOString() };
      setTurns((prev) => [...prev, assistant]);
      setLastMeta((prev) => ({ ...prev, [response.turn_id]: response }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The local model could not answer right now.");
    } finally {
      setPendingSince(null);
    }
  }

  return <section className="space-y-5"><PanelHeader eyebrow="Grounded Q&A" title="Ask the pinned papers" text="Answers are generated locally and checked by a peer-review loop before they appear." />
    <div className="panel min-h-[55vh] p-4 md:p-6">
      <div className="space-y-5">{turns.length === 0 ? <EmptyInset title="No conversation yet" text="Ask a question that can be answered from your pinned papers." /> : turns.map((turn) => <ChatTurn key={turn.id} turn={turn} meta={lastMeta[turn.id]} onCitation={setActiveCitation} />)}{pendingSince ? <LongOperation startedAt={pendingSince} label="Local agents are thinking" /> : null}</div>
      {error ? <p className="mt-4 rounded-2xl bg-rose/10 p-3 text-sm text-rose">{error}</p> : null}
      <form onSubmit={(event) => void submit(event)} className="mt-6 flex gap-3"><label className="sr-only" htmlFor="question">Research question</label><textarea id="question" className="input min-h-16 resize-y" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What does the evidence say about?" /><button className="btn btn-primary self-end" disabled={!question.trim() || Boolean(pendingSince)}><Send className="h-4 w-4" />Send</button></form>
    </div>
    {activeCitation ? <CitationPopover citation={activeCitation} onClose={() => setActiveCitation(null)} paperTitles={paperTitles} onOpenPaper={openReader} /> : null}
  </section>;
}

function ChatTurn({ turn, meta, onCitation }: { turn: Turn; meta?: ChatResponse; onCitation: (citation: Citation) => void }) {
  const isUser = turn.role === "user";
  const notAnswerable = !isUser && turn.content.toLowerCase().includes("not answerable from the attached papers");
  return <article className={cn("rounded-3xl p-5", isUser ? "ml-auto max-w-2xl bg-indigo text-white" : "mr-auto bg-paper border border-line") }>
    <div className="mb-3 flex flex-wrap items-center gap-2"><span className="text-xs font-semibold uppercase tracking-widest opacity-70">{isUser ? "You" : "Assistant"}</span>{meta ? <ConfidenceBadge verified={meta.verified} confidence={meta.confidence} warning={meta.low_confidence_warning} iterations={meta.iterations} /> : null}</div>
    {notAnswerable ? <div className="mb-3 rounded-2xl border border-indigo/20 bg-white/70 p-3 text-sm text-muted">The assistant abstained because the attached evidence was insufficient.</div> : null}
    {isUser ? <p className="whitespace-pre-wrap">{turn.content}</p> : <CitationText content={turn.content} citations={turn.citations ?? []} onCitation={onCitation} />}
    {!isUser ? <VerificationTrailDisclosure turnId={turn.id} /> : null}
  </article>;
}

function CitationText({ content, citations, onCitation }: { content: string; citations: Citation[]; onCitation: (citation: Citation) => void }) {
  const { parts, hits } = mapCitationOccurrences(content, citations);
  return <p className="whitespace-pre-wrap leading-7">{parts.map((part, index) => {
    const match = /^\[([^\]]+)\]$/.exec(part);
    if (!match) return <span key={`${part}-${index}`}>{part}</span>;
    const hit = hits.get(index);
    if (!hit) return <span key={`${part}-${index}`} className="text-indigo-deep">{part}</span>;
    return <button key={`${part}-${index}`} className="mx-0.5 inline-flex h-5 min-w-5 translate-y-[-0.35em] items-center justify-center rounded-full bg-indigo px-1.5 text-[11px] font-bold text-white shadow-sm" onClick={() => onCitation(hit.citation)} aria-label={`Open citation ${hit.index}`}>{hit.index}</button>;
  })}</p>;
}

function CitationPopover({ citation, onClose, paperTitles, onOpenPaper }: { citation: Citation; onClose: () => void; paperTitles?: Map<string, string>; onOpenPaper?: (paperId: string) => void }) {
  const paperTitle = citation.paper_id ? paperTitles?.get(citation.paper_id) : undefined;
  const ordinal = /-(\d+)$/.exec(citation.chunk_id || "")?.[1];
  const facts: Array<[string, string]> = [];
  if (paperTitle || citation.paper_id) facts.push(["Paper", paperTitle ?? "Not pinned in this space"]);
  if (citation.page != null) facts.push(["Page", String(citation.page)]);
  facts.push(["Section", citation.section || "Unknown"]);
  if (ordinal) facts.push(["Passage", `#${Number(ordinal) + 1}`]);
  return <div className="fixed inset-0 z-40 bg-ink/20 p-4 backdrop-blur-sm" onClick={onClose}><aside className="ml-auto flex h-full max-w-md flex-col overflow-y-auto rounded-3xl border border-line bg-paper p-6 shadow-soft" onClick={(e) => e.stopPropagation()}>
    <button className="btn mb-5 h-10 w-10 shrink-0 p-0" onClick={onClose} aria-label="Close citation"><X className="h-4 w-4" /></button>
    <p className="eyebrow mb-2">Source passage</p>
    {paperTitle ? <h3 className="mb-3 font-serif text-xl leading-snug">{paperTitle}</h3> : null}
    <blockquote className="rounded-2xl bg-white p-4 font-serif text-lg leading-7 text-ink">
      {citation.quote ? `\u201C${citation.quote}\u201D` : <span className="text-muted">The stored passage for this citation is unavailable. It was recorded before passage capture was added.</span>}
    </blockquote>
    {citation.claim_text ? <p className="mt-3 text-sm text-muted">Cited claim: {citation.claim_text}</p> : null}
    <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">{facts.map(([label, value]) => <div key={label}><dt className="text-muted">{label}</dt><dd className="break-words">{value}</dd></div>)}</dl>
    {citation.paper_id && paperTitle && onOpenPaper ? <button className="btn mt-5 self-start" onClick={() => { onOpenPaper(citation.paper_id as string); onClose(); }}>Open in paper</button> : null}
  </aside></div>;
}

function VerificationTrailDisclosure({ turnId }: { turnId: string }) {
  const [open, setOpen] = useState(false);
  const [trail, setTrail] = useState<VerificationTrail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open && !trail) api.verification(turnId).then(setTrail).catch((err: unknown) => setError(err instanceof Error ? err.message : "Verification trail unavailable.")); }, [open, trail, turnId]);
  return <div className="mt-5"><button className="btn" onClick={() => setOpen((v) => !v)}><ChevronDown className={cn("h-4 w-4 transition", open && "rotate-180")} />Verification trail</button>{open ? <div className="mt-4 space-y-4">{error ? <p className="text-sm text-rose">{error}</p> : null}{!trail && !error ? <div className="skeleton h-28" /> : null}{trail?.iterations.map((iteration) => <div key={iteration.iteration} className="rounded-2xl border border-line bg-white p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><span className="rounded-full bg-indigo-soft px-3 py-1 text-xs font-semibold text-indigo-deep">Iteration {iteration.iteration}</span><span className="text-sm text-muted">{iteration.verdict?.verdict ?? "Reviewed"}</span><span className="text-sm text-muted">Score {iteration.verdict?.overall_score ?? "?"}</span><span className="text-sm text-muted">{iteration.latency_ms ? `${Math.round(iteration.latency_ms)}ms` : ""}</span></div><p className="mb-3 text-sm text-muted">Action: {iteration.action_taken ?? "?"}</p>{iteration.verdict?.global_feedback ? <p className="mb-3 rounded-xl bg-linen p-3 text-sm">{iteration.verdict.global_feedback}</p> : null}<div className="space-y-2">{iteration.verdict?.claims?.map((claim) => <div key={claim.claim_id ?? claim.claim_text} className="rounded-xl border border-line p-3"><span className={cn("mb-2 inline-flex rounded-full px-2 py-1 text-[11px] font-bold", claim.status === "SUPPORTED" ? "bg-emerald-50 text-emerald-700" : claim.status === "PARTIAL" ? "bg-amber/10 text-amber" : "bg-rose/10 text-rose")}>{claim.status ?? "CLAIM"}</span><p className="text-sm">{claim.claim_text}</p>{claim.evidence_quote ? <p className="mt-2 text-sm text-muted">Evidence: {claim.evidence_quote}</p> : null}{claim.issue ? <p className="mt-2 text-sm text-rose">{claim.issue}</p> : null}</div>)}</div></div>)}</div> : null}</div>;
}


const tagPattern = /(^|\s)#([A-Za-z][A-Za-z0-9_-]*)/g;
function queryTags(value: string): string[] {
  return Array.from(value.matchAll(tagPattern), (match) => `#${match[2].toLowerCase()}`);
}
function toggleQueryTag(value: string, tag: string): string {
  const normalized = tag.toLowerCase();
  const existing = queryTags(value);
  if (existing.includes(normalized)) {
    return value.replace(new RegExp(`(^|\\s)${normalized.replace("#", "\\#")}(?=\\s|$|[,.;:!?])`, "ig"), " ").replace(/\s{2,}/g, " ").trim();
  }
  return `${normalized} ${value}`.trim();
}

function LibraryPanel({ spaceId, pins, refreshSpace, openReader }: { spaceId: string; pins: Pin[]; refreshSpace: () => Promise<void>; openReader: (paperId: string) => void }) {
  const [query, setQuery] = useState("");
  const [includeWeb, setIncludeWeb] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [webResults, setWebResults] = useState<SearchResult[]>([]);
  const [health, setHealth] = useState<SourceHealth[]>([]);
  const [loading, setLoading] = useState(false);
  const [jobs, setJobs] = useState<Record<string, IngestJob | { status: string; paper_id: string }>>({});
  const [domainTags, setDomainTags] = useState<DomainTag[]>([]);

  useEffect(() => { api.domainTags().then(setDomainTags).catch(() => setDomainTags([])); }, []);

  const activeTags = queryTags(query);
  const activeSet = new Set(activeTags);
  const fragment = /#([A-Za-z0-9_-]*)$/.exec(query);
  const visibleTags = fragment?.[1]
    ? domainTags.filter((tag) => tag.tag.toLowerCase().includes(fragment[1].toLowerCase()) || tag.label.toLowerCase().includes(fragment[1].toLowerCase()))
    : domainTags;

  async function search(event: FormEvent) { event.preventDefault(); if (!query.trim()) return; setLoading(true); try { const response = await api.search(spaceId, query.trim(), includeWeb); setResults(response.results ?? []); setWebResults(response.web_results ?? []); setHealth(response.source_health ?? []); } finally { setLoading(false); } }
  async function pin(result: SearchResult) {
    const job = await api.pinPaper(spaceId, result.paper);
    setJobs((prev) => ({ ...prev, [identity(result.paper)]: { ...job, paper_id: job.paper_id } }));
    const poll = window.setInterval(async () => {
      const status = await api.paperStatus(job.paper_id).catch(() => ({ status: "FAILED", paper_id: job.paper_id }));
      setJobs((prev) => ({ ...prev, [identity(result.paper)]: { ...status, paper_id: job.paper_id } }));
      if (isTerminalStatus(status.status)) { window.clearInterval(poll); await refreshSpace(); }
    }, 2500);
  }
  async function saveWeb(result: SearchResult) {
    const url = result.paper.url || result.paper.pdf_url || "";
    if (!url) return;
    const job = await api.captureWeb(spaceId, url, result.paper.title);
    setJobs((prev) => ({ ...prev, [identity(result.paper)]: { ...job, paper_id: job.paper_id } }));
    await refreshSpace();
  }
  const pinnedKeys = new Set(pins.flatMap((pin) => [pin.doi, pin.arxiv_id, pin.title?.toLowerCase()].filter(Boolean) as string[]));
  const isPinned = (paper: SearchResult["paper"]) => Boolean(
    (paper.doi && pinnedKeys.has(paper.doi)) ||
    (paper.arxiv_id && pinnedKeys.has(paper.arxiv_id)) ||
    (paper.title && pinnedKeys.has(paper.title.toLowerCase()))
  );
  return <section className="space-y-5"><PanelHeader eyebrow="Discovery" title="Search and pin papers" text="Query scholarly sources, inspect source health, then attach papers to this space." />
    <PdfUpload spaceId={spaceId} refreshSpace={refreshSpace} openReader={openReader} />
    <form className="panel flex flex-col gap-3 p-4" onSubmit={(event) => void search(event)}>
      <div className="flex flex-col gap-3 sm:flex-row"><input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="#ml retrieval augmented generation" list="domain-tag-suggestions" /><button className="btn btn-primary" disabled={loading}>{loading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}Search</button></div>
      <div className="flex flex-wrap items-center gap-3 text-sm"><label className="inline-flex items-center gap-2 text-muted"><input type="checkbox" checked={includeWeb} onChange={(e) => setIncludeWeb(e.target.checked)} />Include web results</label>{query.trim() ? <a className="inline-flex items-center gap-1 text-indigo-deep hover:underline" href={scholarUrl(query)} target="_blank" rel="noreferrer"><GraduationCap className="h-4 w-4" />Open in Google Scholar</a> : null}</div>
      <datalist id="domain-tag-suggestions">{domainTags.map((tag) => <option key={tag.tag} value={tag.tag}>{tag.label}</option>)}</datalist>
      {activeTags.length ? <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Active domains</span>{activeTags.map((tag) => <button key={tag} type="button" className="rounded-full bg-indigo px-3 py-1 text-white shadow-sm" onClick={() => setQuery((value) => toggleQueryTag(value, tag))}>{tag}<X className="ml-1 inline h-3 w-3" /></button>)}</div> : null}
      <div className="max-h-28 overflow-y-auto pr-1"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Domain tags</p><div className="flex flex-wrap gap-2">{visibleTags.map((tag) => <button key={tag.tag} type="button" title={tag.description} className={cn("rounded-full border px-3 py-1.5 text-sm transition", activeSet.has(tag.tag.toLowerCase()) ? "border-indigo bg-indigo text-white" : "border-line bg-white text-muted hover:text-ink")} onClick={() => setQuery((value) => toggleQueryTag(value, tag.tag))}>{tag.tag} <span className="hidden sm:inline">{tag.label}</span></button>)}</div></div>
    </form>
    {health.filter((s) => s.status !== "ok" && s.status !== "healthy").map((s) => <p key={s.source} className="rounded-2xl border border-amber/20 bg-amber/10 p-3 text-sm text-amber">{s.source}: {s.error ?? s.status}</p>)}
    {loading ? <div className="grid gap-4">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-40" />)}</div> : <div className="space-y-6">
      <SearchSection title="Papers" count={results.length}>{results.map((result) => <SearchResultCard key={`${result.paper.source}-${result.paper.title}`} result={result} disabled={isPinned(result.paper)} job={jobs[identity(result.paper)]} onPin={() => void pin(result)} onSaveWeb={() => void saveWeb(result)} />)}</SearchSection>
      {includeWeb && webResults.length ? <SearchSection title="From the web" count={webResults.length}>{webResults.map((result) => <SearchResultCard key={`${result.paper.source}-${result.paper.title}`} result={result} disabled={isPinned(result.paper)} job={jobs[identity(result.paper)]} onPin={() => void pin(result)} onSaveWeb={() => void saveWeb(result)} />)}</SearchSection> : null}
    </div>}
    <PinnedPapers pins={pins} onOpen={openReader} onUnpin={async (paperId) => { await api.unpinPaper(spaceId, paperId); await refreshSpace(); }} />
  </section>;
}

function SearchSection({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return <section><div className="mb-3 flex items-center gap-3"><h3 className="font-serif text-2xl">{title}</h3><span className="rounded-full bg-linen px-3 py-1 text-xs text-muted">{count}</span></div><div className="grid gap-4">{count ? children : <EmptyInset title={`No ${title.toLowerCase()} yet`} text="Run a search to fill this section." />}</div></section>;
}

/** Stable client-side key for a search result (search results have no backend paper id yet). */
function identity(paper: SearchResult["paper"]): string {
  return paper.doi || paper.arxiv_id || paper.openalex_id || paper.url || paper.pdf_url || paper.title || "unknown";
}

function scholarUrl(query: string): string {
  return `https://scholar.google.com/scholar?q=${encodeURIComponent(query.replace(tagPattern, " ").replace(/\s{2,}/g, " ").trim() || query)}`;
}

function hostName(value?: string | null): string {
  if (!value) return "";
  try { return new URL(value).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function SearchResultCard({ result, disabled, job, onPin, onSaveWeb }: { result: SearchResult; disabled: boolean; job?: { status: string }; onPin: () => void; onSaveWeb: () => void }) {
  const paper = result.paper;
  const isWeb = paper.source === "web";
  const url = paper.url || paper.pdf_url;
  return <article className={cn("paper-card p-5", isWeb && "border-indigo/30 bg-indigo-soft/20")}><div className="flex flex-col gap-4 md:flex-row md:justify-between"><div><p className="mb-2 flex flex-wrap gap-2 text-xs"><span className={cn("rounded-full px-2 py-1", isWeb ? "bg-white text-indigo-deep" : "bg-indigo-soft text-indigo-deep")}>{isWeb ? <Globe className="mr-1 inline h-3 w-3" /> : null}{paper.source}</span>{isWeb && hostName(url) ? <span className="rounded-full bg-linen px-2 py-1 text-muted">{hostName(url)}</span> : null}{paper.year ? <span className="rounded-full bg-linen px-2 py-1 text-muted">{paper.year}</span> : null}{typeof result.score === "number" ? <span className="rounded-full bg-linen px-2 py-1 text-muted">score {result.score.toFixed(2)}</span> : null}</p><h3 className="font-serif text-2xl">{paper.title}</h3><p className="mt-1 text-sm text-muted">{isWeb ? hostName(url) : paper.authors?.join(", ") || paper.venue || "Unknown authors"}</p></div><div className="flex flex-wrap gap-2 self-start"><button className="btn btn-primary" disabled={disabled || Boolean(job && !isTerminalStatus(job.status))} onClick={isWeb ? onSaveWeb : onPin}>{job ? job.status : disabled ? "Pinned" : isWeb ? "Save to space" : "Pin"}</button>{isWeb ? null : <a className="btn" href={scholarUrl(paper.title)} target="_blank" rel="noreferrer"><GraduationCap className="h-4 w-4" />Scholar</a>}{isWeb && url ? <a className="btn" href={url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open page</a> : null}</div></div><p className="mt-4 line-clamp-3 text-sm leading-6 text-muted">{paper.abstract || result.rank_explanation || "No abstract available."}</p>{!isWeb && url ? <a className="mt-3 inline-flex items-center gap-1 text-sm text-indigo-deep hover:underline" href={url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open source</a> : null}</article>;
}

function ComparePanel({ spaceId, pins }: { spaceId: string; pins: Pin[] }) {
  const [selected, setSelected] = useState<string[]>(pins.slice(0, 2).map((p) => p.id));
  const [refresh, setRefresh] = useState(false);
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [report, setReport] = useState<ComparisonReport | null>(null);
  const [previous, setPrevious] = useState<ComparisonSummary[]>([]);
  useEffect(() => { api.comparisons(spaceId).then((r) => setPrevious(asList(r))).catch(() => setPrevious([])); }, [spaceId]);
  async function run() { if (selected.length < 2) return; setPendingSince(Date.now()); try { setReport(await api.compare(spaceId, selected, refresh)); setPrevious(asList(await api.comparisons(spaceId))); } finally { setPendingSince(null); } }
  return <section className="space-y-5"><PanelHeader eyebrow="Synthesis" title="Compare pinned papers" text="Generate a matrix plus commonalities, contradictions and gaps. Comparisons can take up to 90 seconds locally." /><div className="panel p-5"><div className="grid gap-3 md:grid-cols-2">{pins.map((paper) => <label key={paper.id} className="flex items-start gap-3 rounded-2xl border border-line bg-paper p-3"><input type="checkbox" className="mt-1" checked={selected.includes(paper.id)} onChange={(e) => setSelected((prev) => e.target.checked ? [...prev, paper.id] : prev.filter((id) => id !== paper.id))} /><span><strong className="block">{paper.title}</strong><small className="text-muted">{paper.year ?? paper.venue ?? shortId(paper.id)}</small></span></label>)}</div><label className="mt-4 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />Refresh cached report</label><button className="btn btn-primary mt-4" disabled={selected.length < 2 || Boolean(pendingSince)} onClick={() => void run()}><Sparkles className="h-4 w-4" />Run comparison</button></div>{pendingSince ? <LongOperation startedAt={pendingSince} label="Comparison agents are reviewing papers" /> : null}{report ? <ComparisonView report={report} pins={pins} /> : null}<div className="panel p-5"><h3 className="font-serif text-2xl">Previous reports</h3><div className="mt-3 space-y-2">{previous.map((item) => <button key={item.id} className="flex w-full items-center justify-between rounded-2xl border border-line bg-paper p-3 text-left text-sm" onClick={async () => setReport(await api.comparison(item.id))}><span>{dateLabel(item.generated_at)} · {item.paper_ids.length} papers</span><span>{typeof item.confidence === "number" ? `${Math.round(item.confidence * 100)}%` : "Open"}</span></button>)}</div></div></section>;
}

function ComparisonView({ report, pins }: { report: ComparisonReport; pins: Pin[] }) {
  const [sharing, setSharing] = useState<ShareItem | null>(null);
  const labels = report.paper_labels ?? Object.fromEntries(pins.map((p, i) => [`P${i + 1}`, p.title]));
  const columns = Object.keys(labels);
  function shareFinding(kind: "Commonality" | "Contradiction" | "Gap", item: JsonValue, index: number) {
    const sourceKind = { Commonality: "commonality", Contradiction: "contradiction", Gap: "gap" } as const;
    const value = item && typeof item === "object" && !Array.isArray(item) ? item : null;
    const text = kind === "Commonality" && typeof value?.text === "string" ? value.text
      : kind === "Gap" && typeof value?.description === "string" ? value.description
      : kind === "Contradiction" && value
        ? `${typeof value.topic === "string" ? `${value.topic}: ` : ""}${typeof value.paper_a_claim === "string" ? value.paper_a_claim : ""} vs ${typeof value.paper_b_claim === "string" ? value.paper_b_claim : ""}`
        : typeof item === "string" ? item : "";
    if (!text.trim() || text.trim() === "vs") return;
    const ids: JsonValue | undefined = kind === "Contradiction"
      ? [value?.paper_a_id ?? null, value?.paper_b_id ?? null]
      : kind === "Commonality" ? value?.paper_ids : value?.supporting_paper_ids;
    const paperIds: JsonValue[] = Array.isArray(ids) ? ids : [];
    const cited = paperIds.filter((id): id is string => typeof id === "string")
      .map((id) => pins.find((pin) => pin.id === id)?.title)
      .filter((title): title is string => Boolean(title));
    setSharing({ id: `${report.id}-${kind}-${index}`, source: { type: "finding", id: report.id, kind: sourceKind[kind], index }, kind, text, citation: [...new Set(cited)].join("; ") || undefined, warning: !report.verified || typeof report.confidence !== "number" || report.confidence < 0.9 ? "This finding has not been verified with high confidence. Review the evidence before sharing." : undefined });
  }
  return <article className="panel overflow-hidden p-5"><div className="mb-4 flex flex-wrap items-center gap-3"><h3 className="font-serif text-3xl">Comparison report</h3><ConfidenceBadge verified={report.verified} confidence={report.confidence} /></div>{report.matrix?.rows?.length ? <div className="overflow-x-auto rounded-2xl border border-line"><table className="min-w-full divide-y divide-line text-sm"><thead className="bg-linen"><tr><th className="px-4 py-3 text-left">Dimension</th>{columns.map((column) => <th key={column} className="min-w-64 px-4 py-3 text-left">{labels[column] ?? column}</th>)}</tr></thead><tbody className="divide-y divide-line bg-white/70">{report.matrix.rows.map((row) => <tr key={row.dimension}><th className="px-4 py-4 text-left align-top font-medium">{row.dimension}</th>{columns.map((column) => <td key={column} className="whitespace-pre-wrap px-4 py-4 align-top text-muted">{textFromJson(row.cells[column])}</td>)}</tr>)}</tbody></table></div> : null}<JsonSection title="Commonalities" value={report.commonalities} tone="emerald" onShare={(item, index) => shareFinding("Commonality", item, index)} /><JsonSection title="Contradictions" value={report.contradictions} tone="rose" onShare={(item, index) => shareFinding("Contradiction", item, index)} /><JsonSection title="Gaps" value={report.gaps} tone="amber" onShare={(item, index) => shareFinding("Gap", item, index)} />{sharing ? <SharePreview key={sharing.id} item={sharing} onClose={() => setSharing(null)} /> : null}</article>;
}

function JsonSection({ title, value, tone, onShare }: { title: string; value?: JsonValue; tone: "emerald" | "rose" | "amber"; onShare: (item: JsonValue, index: number) => void }) {
  if (value === undefined || value === null) return null;
  const items = Array.isArray(value) ? value : [value];
  const color = tone === "emerald" ? "border-emerald-200 bg-emerald-50" : tone === "rose" ? "border-rose/20 bg-rose/5" : "border-amber/20 bg-amber/10";
  return <section className="mt-6"><h4 className="mb-3 font-serif text-2xl">{title}</h4><div className="grid gap-3 md:grid-cols-2">{items.map((item, index) => <div key={index} className={cn("rounded-2xl border p-4 text-sm whitespace-pre-wrap", color)}>{textFromJson(item)}<button type="button" className="btn mt-3 h-9 px-3" onClick={() => onShare(item, index)}><Share2 className="h-4 w-4" />Share this finding</button></div>)}</div></section>;
}

interface SelectionAnchor { chunkId: string; start: number; end: number; quote: string; x: number; y: number }

function PaperReader({ spaceId, target, onClose }: { spaceId: string; target: ReaderTarget; onClose: () => void }) {
  const [content, setContent] = useState<PaperContent | null>(null);
  const [annotations, setAnnotations] = useState<Note[]>([]);
  const [active, setActive] = useState<Note | null>(null);
  const [selection, setSelection] = useState<SelectionAnchor | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const loadAnnotations = useCallback(async () => setAnnotations(asList(await api.annotations(spaceId, target.paperId))), [spaceId, target.paperId]);

  useEffect(() => {
    setContent(null);
    setError(null);
    Promise.all([api.paperContent(target.paperId, spaceId), api.annotations(spaceId, target.paperId)])
      .then(([paperContent, notes]) => { setContent(paperContent); setAnnotations(asList(notes)); })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to open paper."));
  }, [spaceId, target.paperId]);

  useEffect(() => {
    if (!target.noteId || !content) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`annotation-${target.noteId}`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      const note = annotations.find((item) => item.id === target.noteId);
      if (note) setActive(note);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [annotations, content, target.noteId]);

  function textOffset(root: HTMLElement, node: Node, offset: number): number {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let total = 0;
    let current = walker.nextNode();
    while (current) {
      if (current === node) return total + offset;
      total += current.textContent?.length ?? 0;
      current = walker.nextNode();
    }
    return total;
  }

  function captureSelection() {
    const selected = window.getSelection();
    if (!selected || selected.rangeCount === 0 || selected.isCollapsed) return;
    const range = selected.getRangeAt(0);
    // Offsets must be measured against the body paragraph only. The chunk <section>
    // also contains a section/page label, and counting it would shift every offset.
    const startEl = range.startContainer.parentElement?.closest<HTMLElement>("[data-chunk-body]");
    const endEl = range.endContainer.parentElement?.closest<HTMLElement>("[data-chunk-body]");
    if (!startEl || !endEl || startEl.dataset.chunkBody !== endEl.dataset.chunkBody) return;
    const start = textOffset(startEl, range.startContainer, range.startOffset);
    const end = textOffset(startEl, range.endContainer, range.endOffset);
    if (end <= start) return;
    const rect = range.getBoundingClientRect();
    setSelection({ chunkId: startEl.dataset.chunkBody || "", start, end, quote: selected.toString(), x: rect.left + rect.width / 2, y: rect.top });
  }

  async function saveAnchor(noteContent: string) {
    if (!selection) return;
    await api.createNote(spaceId, noteContent, target.paperId, { chunk_id: selection.chunkId, anchor_quote: selection.quote, anchor_start: selection.start, anchor_end: selection.end, color: "yellow" });
    setSelection(null);
    setDraft("");
    window.getSelection()?.removeAllRanges();
    await loadAnnotations();
  }

  const external = content?.paper.local_pdf_available ? api.uploadedFileUrl(target.paperId) : content?.paper.url || content?.paper.pdf_url;
  return <div className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Paper preview" onMouseUp={captureSelection} onKeyUp={captureSelection}>
    <aside className="ml-auto flex h-full w-full max-w-4xl flex-col border-l border-line bg-paper shadow-soft">
      <header className="border-b border-line bg-white/80 p-5 backdrop-blur">
        <div className="flex items-start justify-between gap-4"><div><p className="eyebrow mb-2">Paper preview</p><h2 className="font-serif text-3xl leading-tight">{content?.paper.title ?? "Loading paper"}</h2>{content ? <p className="mt-2 text-sm text-muted">{content.paper.authors.join(", ") || content.paper.venue || "Unknown authors"} {content.paper.year ? `· ${content.paper.year}` : ""}</p> : null}</div><button className="btn h-10 w-10 p-0" onClick={onClose} aria-label="Close paper preview"><X className="h-4 w-4" /></button></div>
        {content ? <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-indigo-soft px-2 py-1 text-indigo-deep">{content.paper.source ?? "paper"}</span><span className="rounded-full bg-linen px-2 py-1 text-muted">{content.paper.ingest_status ?? "UNKNOWN"}</span>{external ? <a className="rounded-full bg-white px-2 py-1 text-indigo-deep hover:underline" href={external} target="_blank" rel="noreferrer">{content.paper.local_pdf_available ? "Open original PDF" : "External link"}</a> : null}</div> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10">
        {error ? <p className="rounded-2xl bg-rose/10 p-4 text-rose">{error}</p> : null}
        {!content && !error ? <div className="skeleton h-96" /> : null}
        {content ? <div className="mx-auto max-w-3xl space-y-8">{content.chunks.length === 0 ? <p className="rounded-2xl border border-amber/30 bg-amber/10 p-4 text-sm text-ink">No extractable text is available for citations. {content.paper.local_pdf_available ? "Open the original PDF above; scanned pages need OCR before they can be cited." : "Try an accessible PDF or abstract."}</p> : null}{content.chunks.map((chunk) => <ReaderChunk key={chunk.chunk_id} chunk={chunk} annotations={annotations.filter((note) => note.chunk_id === chunk.chunk_id)} onOpen={setActive} />)}</div> : null}
      </div>
      {selection ? <div className="fixed z-[60] w-72 -translate-x-1/2 rounded-2xl border border-line bg-white p-3 shadow-card" style={{ left: selection.x, top: Math.max(selection.y - 12, 12) }}><p className="mb-2 line-clamp-2 text-xs text-muted">“{selection.quote}”</p><div className="flex gap-2"><button className="btn btn-primary h-9 px-3" onClick={() => void saveAnchor("")}>Highlight</button><button className="btn h-9 px-3" onClick={() => setDraft((value) => value || " ")}>Add note</button></div>{draft ? <div className="mt-2"><textarea className="input min-h-24" value={draft.trimStart()} onChange={(e) => setDraft(e.target.value)} placeholder="Attach a note" /><button className="btn btn-primary mt-2 h-9 px-3" onClick={() => void saveAnchor(draft.trim())}>Save</button></div> : null}</div> : null}
      {active ? <AnnotationCard note={active} onClose={() => setActive(null)} onDelete={async () => { await api.deleteNote(active.id); setActive(null); await loadAnnotations(); }} onSave={async (value) => { const updated = await api.updateNote(active.id, value); setActive(updated); await loadAnnotations(); }} /> : null}
    </aside>
  </div>;
}

function ReaderChunk({ chunk, annotations, onOpen }: { chunk: PaperContentChunk; annotations: Note[]; onOpen: (note: Note) => void }) {
  const pieces: Array<{ text: string; note?: Note }> = [];
  let cursor = 0;
  const sorted = annotations
    .filter((note) => typeof note.anchor_start === "number" && typeof note.anchor_end === "number" && note.anchor_end > note.anchor_start)
    .sort((a, b) => (a.anchor_start ?? 0) - (b.anchor_start ?? 0));
  for (const note of sorted) {
    const rawStart = Math.max(0, Math.min(note.anchor_start ?? 0, chunk.text.length));
    const end = Math.max(rawStart, Math.min(note.anchor_end ?? rawStart, chunk.text.length));
    // Clip against already-painted ranges so a partially overlapping highlight still
    // renders (and stays clickable) instead of disappearing. Fully contained ranges
    // have no visible remainder; those stay reachable from the Notes tab.
    const start = Math.max(rawStart, cursor);
    if (end <= start) continue;
    if (start > cursor) pieces.push({ text: chunk.text.slice(cursor, start) });
    pieces.push({ text: chunk.text.slice(start, end), note });
    cursor = end;
  }
  if (cursor < chunk.text.length) pieces.push({ text: chunk.text.slice(cursor) });
  return <section data-chunk-id={chunk.chunk_id} className="scroll-mt-28 rounded-3xl border border-transparent p-1 focus-within:border-indigo/30"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{chunk.section || "Section unknown"}{chunk.page ? ` · p. ${chunk.page}` : ""}</p><p data-chunk-body={chunk.chunk_id} className="whitespace-pre-wrap font-serif text-lg leading-9 text-ink">{pieces.map((piece, index) => {
    const note = piece.note;
    return note ? <button id={`annotation-${note.id}`} key={`${note.id}-${index}`} className="rounded bg-amber/30 px-0.5 text-left underline decoration-amber decoration-2 underline-offset-4 focus:outline-none focus:ring-2 focus:ring-amber" onClick={() => onOpen(note)} aria-label={`Highlight: ${note.anchor_quote || piece.text}`}>{piece.text}</button> : <span key={`text-${index}`}>{piece.text}</span>;
  })}</p></section>;
}

function AnnotationCard({ note, onClose, onDelete, onSave }: { note: Note; onClose: () => void; onDelete: () => Promise<void>; onSave: (content: string) => Promise<void> }) {
  const [value, setValue] = useState(note.content);
  useEffect(() => setValue(note.content), [note]);
  return <div className="absolute bottom-5 right-5 z-[70] w-[min(26rem,calc(100%-2.5rem))] rounded-3xl border border-line bg-white p-5 shadow-soft"><div className="mb-3 flex items-start justify-between gap-3"><div><p className="eyebrow mb-2">Annotation</p>{note.anchor_quote ? <blockquote className="rounded-2xl bg-amber/10 p-3 font-serif text-sm">“{note.anchor_quote}”</blockquote> : null}</div><button className="btn h-9 w-9 p-0" onClick={onClose} aria-label="Close annotation"><X className="h-4 w-4" /></button></div><textarea className="input min-h-28" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Highlight note (optional)" /><div className="mt-3 flex gap-2"><button className="btn btn-primary" onClick={() => void onSave(value)}><Check className="h-4 w-4" />Save</button><button className="btn text-rose" onClick={() => void onDelete()}><Trash2 className="h-4 w-4" />Delete</button></div></div>;
}

function NotesPanel({ spaceId, pins, openReader }: { spaceId: string; pins: Pin[]; openReader: (paperId: string, noteId?: string) => void }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [content, setContent] = useState("");
  const [paperId, setPaperId] = useState<string>("");
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [refreshAuto, setRefreshAuto] = useState(false);
  const [generating, setGenerating] = useState<string | null>(null);
  const [sharing, setSharing] = useState<ShareItem | null>(null);
  const pinTitles = new Map(pins.map((pin) => [pin.id, pin.title]));
  const load = useCallback(() => { api.notes(spaceId).then((r) => setNotes(asList(r))).catch(() => setNotes([])); }, [spaceId]);
  useEffect(() => { load(); }, [load]);
  async function create() { if (!content.trim()) return; await api.createNote(spaceId, content.trim(), paperId || null); setContent(""); load(); }
  return <section className="space-y-5"><PanelHeader eyebrow="Notebook" title="Notes and annotations" text="Write manual notes or generate structured paper notes locally." /><div className="panel p-5"><div className="grid gap-4 md:grid-cols-2"><div><label className="mb-2 block text-sm font-medium" htmlFor="note">Markdown note</label><textarea id="note" className="input min-h-52" value={content} onChange={(e) => setContent(e.target.value)} placeholder="# Observation\nWhat stands out?" /><select className="input mt-3" value={paperId} onChange={(e) => setPaperId(e.target.value)}><option value="">Space-level note</option>{pins.map((pin) => <option key={pin.id} value={pin.id}>{pin.title}</option>)}</select><button className="btn btn-primary mt-3" onClick={() => void create()}><Plus className="h-4 w-4" />Save note</button></div><div className="rounded-2xl border border-line bg-paper p-4"><p className="eyebrow mb-3">Preview</p><Markdown content={content || "_Your preview will appear here._"} /></div></div></div><div className="panel p-5"><div className="mb-2 flex flex-wrap items-center gap-3"><h3 className="font-serif text-2xl">Auto notes</h3><label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={refreshAuto} onChange={(e) => setRefreshAuto(e.target.checked)} /> Regenerate if a note already exists</label></div><p className="mb-4 text-sm text-muted">Pick a pinned paper to generate structured notes locally (summary, contributions, methodology, results, limitations). This runs on your own models and usually takes 10&ndash;40 seconds.</p><div className="flex flex-wrap gap-2">{pins.map((pin) => { const busy = generating === pin.id; return <button key={pin.id} className="btn" disabled={Boolean(generating)} title={`Generate notes for ${pin.title}`} onClick={async () => { setGenerating(pin.id); try { await api.autoNote(spaceId, pin.id, refreshAuto); await load(); } finally { setGenerating(null); } }}>{busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{busy ? "Generating notes…" : `Generate: ${pin.title.slice(0, 32)}`}</button>; })}</div>{generating ? <p className="mt-3 text-sm text-muted">Reading the paper and drafting notes locally — this can take up to a minute.</p> : null}</div><div className="grid gap-4">{notes.map((note) => <article key={note.id} className="paper-card p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted">{note.source ?? "manual"} · {dateLabel(note.updated_at ?? note.created_at)} {note.paper_id ? `· ${pinTitles.get(note.paper_id) ?? shortId(note.paper_id)}` : ""}</p><div className="flex flex-wrap gap-2">{note.paper_id && note.chunk_id ? <button className="btn h-9 px-3" onClick={() => openReader(note.paper_id as string, note.id)}>Open in paper</button> : null}<button type="button" className="btn h-9 px-3" disabled={!note.content.trim() && !note.anchor_quote?.trim()} onClick={() => setSharing({ id: note.id, source: { type: "note", id: note.id }, kind: "Saved note", text: note.content || note.anchor_quote || "", citation: note.paper_id ? pinTitles.get(note.paper_id) : undefined })}><Share2 className="h-4 w-4" />Share note</button><button className="btn h-9 px-3" onClick={() => setEditing((prev) => ({ ...prev, [note.id]: note.content }))}>Edit</button><button className="btn h-9 px-3 text-rose" onClick={async () => { await api.deleteNote(note.id); load(); }}><Trash2 className="h-4 w-4" /></button></div></div>{note.anchor_quote ? <blockquote className="mb-3 rounded-2xl border-l-4 border-amber bg-amber/10 p-3 font-serif text-sm">“{note.anchor_quote}”</blockquote> : null}{editing[note.id] !== undefined ? <div><textarea className="input min-h-44" value={editing[note.id]} onChange={(e) => setEditing((prev) => ({ ...prev, [note.id]: e.target.value }))} /><button className="btn btn-primary mt-3" onClick={async () => { await api.updateNote(note.id, editing[note.id]); setEditing((prev) => { const next = { ...prev }; delete next[note.id]; return next; }); load(); }}><Check className="h-4 w-4" />Update</button></div> : note.content ? <Markdown content={note.content} /> : <p className="text-sm text-muted">Highlight only.</p>}</article>)}</div>{sharing ? <SharePreview key={sharing.id} item={sharing} onClose={() => setSharing(null)} /> : null}</section>;
}

function CommandPalette({ spaceId }: { spaceId: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ContentHit[]>([]);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setOpen(true); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  useEffect(() => { if (!open || query.trim().length < 2) { setHits([]); return; } const handle = window.setTimeout(() => { api.searchContent(spaceId, query.trim()).then((r) => setHits(asList(r))).catch(() => setHits([])); }, 250); return () => window.clearTimeout(handle); }, [open, query, spaceId]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 bg-ink/20 p-4 backdrop-blur-sm" onClick={() => setOpen(false)}><div className="mx-auto mt-20 max-w-2xl rounded-3xl border border-line bg-paper p-4 shadow-soft" onClick={(e) => e.stopPropagation()}><div className="flex items-center gap-3"><Search className="h-5 w-5 text-muted" /><input autoFocus className="w-full bg-transparent py-3 outline-none" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes and turns?" /><button className="btn h-9 w-9 p-0" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button></div><div className="mt-3 max-h-96 overflow-auto space-y-2">{hits.map((hit) => <div key={`${hit.type}-${hit.id}`} className="rounded-2xl border border-line bg-white p-3"><span className="text-xs uppercase tracking-widest text-indigo-deep">{hit.type}</span><p className="mt-1 text-sm text-muted">{hit.snippet}</p></div>)}</div></div></div>;
}

function PanelHeader({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) { return <header><p className="eyebrow mb-2">{eyebrow}</p><h2 className="font-serif text-4xl tracking-tight md:text-5xl">{title}</h2><p className="mt-3 max-w-2xl text-muted">{text}</p></header>; }
function EmptyInset({ title, text }: { title: string; text: string }) { return <div className="rounded-3xl border border-dashed border-line bg-paper p-10 text-center"><h3 className="font-serif text-2xl">{title}</h3><p className="mt-2 text-muted">{text}</p></div>; }
function WorkspaceShellSkeleton() { return <main className="min-h-screen p-8"><div className="mx-auto max-w-6xl"><div className="skeleton mb-6 h-14 w-72" /><div className="panel p-6"><div className="skeleton h-96" /></div></div></main>; }
