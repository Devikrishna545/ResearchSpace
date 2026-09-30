"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Check, CircleCheck, ExternalLink, FileText, Globe, GraduationCap, History, Library, LoaderCircle, MessageSquare, Plus, RefreshCw, Search, Share2, Sparkles, Trash2, X } from "lucide-react";
import { api, asList, ApiError } from "@/lib/api";
import { findQuoteRange } from "@/lib/quote-highlight";
import { allSelected, mapWithConcurrency, toggleAll, toggleOne } from "@/lib/selection";
import type { ComparisonReport, ComparisonSummary, ContentHit, DomainTag, JsonValue, Memory, Note, PaperContent, PaperContentChunk, Pin, ReaderTarget, SearchResult, SourceHealth, SpaceDetail } from "@/lib/types";
import { cn, dateLabel, isTerminalStatus, shortId, textFromJson } from "@/lib/utils";
import { Markdown } from "./markdown";
import { LongOperation } from "./long-operation";
import { ConfidenceBadge } from "./confidence-badge";
import { SharePreview, type ShareItem } from "./share-preview";
import { PdfUpload } from "./pdf-upload";
import { ChatPanel, type ChatFocus, type ChatPrefill } from "./chat/chat-panel";
import { useConfirm, type ConfirmOptions } from "./workspace/confirm-dialog";
import { SpaceMemoryCard } from "./workspace/space-memory";
import { EmptyInset, ModuleLayout, PanelHeader, RailCard, SelectAllToggle } from "./workspace/ui";

type Tab = "library" | "chat" | "compare" | "notes";
type Confirm = (options: ConfirmOptions) => Promise<boolean>;
// Library is the opening module of a research space; Chat follows it.
const tabs: Array<{ id: Tab; label: string; icon: typeof MessageSquare }> = [
  { id: "library", label: "Library", icon: Library },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "compare", label: "Compare", icon: BookOpen },
  { id: "notes", label: "Notes", icon: FileText }
];

export function SpaceWorkspace({ spaceId }: { spaceId: string }) {
  const [space, setSpace] = useState<SpaceDetail | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("library");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readerTarget, setReaderTarget] = useState<ReaderTarget | null>(null);
  const [chatPrefill, setChatPrefill] = useState<ChatPrefill | null>(null);
  const [chatFocus, setChatFocus] = useState<ChatFocus | null>(null);
  const { confirm, dialog } = useConfirm();

  const refreshSpace = useCallback(async () => {
    const value = await api.space(spaceId);
    setSpace(value);
  }, [spaceId]);

  const refreshMemory = useCallback(async () => {
    setMemoryLoading(true);
    try { setMemory(await api.memory(spaceId)); } catch { /* memory is optional context */ } finally { setMemoryLoading(false); }
  }, [spaceId]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        setSpace(await api.space(spaceId));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Unable to load this research space.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [spaceId]);

  // Memory is fetched only when the user opens it, and refreshed on each open because
  // it is updated in the background after chat answers.
  useEffect(() => { if (memoryOpen) void refreshMemory(); }, [memoryOpen, refreshMemory]);

  const unpin = useCallback(async (paper: Pin) => {
    const ok = await confirm({ title: "Remove this paper?", message: `“${paper.title}” will be unpinned from this space. Its notes stay in the Notes tab and you can pin it again later.`, confirmLabel: "Remove paper" });
    if (!ok) return;
    await api.unpinPaper(spaceId, paper.id);
    await refreshSpace();
  }, [confirm, refreshSpace, spaceId]);

  if (loading) return <WorkspaceShellSkeleton />;
  if (error || !space) return <main className="mx-auto max-w-3xl p-8"><div className="panel p-8"><Link className="btn mb-5" href="/"><ArrowLeft className="h-4 w-4" />Dashboard</Link><h1 className="font-serif text-3xl">Unable to open space</h1><p className="mt-3 text-muted">{error ?? "The space was not found."}</p></div></main>;

  const openReader = (target: ReaderTarget) => setReaderTarget(target);
  const openChat = (sessionId: string) => { setActiveTab("chat"); setChatFocus({ sessionId, nonce: Date.now() }); };
  const memorySlot = <SpaceMemoryCard spaceId={spaceId} memory={memory} loading={memoryLoading} open={memoryOpen} onOpenChange={setMemoryOpen} onRefresh={() => void refreshMemory()}
    onAsk={(text) => { setActiveTab("chat"); setChatPrefill({ text, nonce: Date.now() }); }} />;

  return (
    <div className="flex min-h-screen bg-transparent">
      <CommandPalette spaceId={spaceId} onOpenChat={openChat} />
      <aside className="sticky top-0 hidden h-screen w-80 shrink-0 flex-col overflow-hidden border-r border-line/80 bg-paper/80 p-5 backdrop-blur lg:flex">
        <Link className="mb-6 inline-flex items-center gap-2 text-sm text-muted hover:text-indigo-deep" href="/"><ArrowLeft className="h-4 w-4" />Dashboard</Link>
        <h1 className="font-serif text-3xl leading-tight text-ink">{space.name}</h1>
        <p className="mt-2 text-sm text-muted">{space.pins.length} pinned papers</p>
        <nav className="mt-8 space-y-2" aria-label="Space navigation">
          {tabs.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} aria-current={activeTab === item.id ? "page" : undefined} className={cn("flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm transition", activeTab === item.id ? "bg-indigo text-white shadow-card" : "hover:bg-white")} onClick={() => setActiveTab(item.id)}><Icon className="h-4 w-4" />{item.label}</button>;
          })}
        </nav>
        <PinnedPapers pins={space.pins} onOpen={(paperId) => openReader({ paperId })} onUnpin={unpin} />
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
        <div className="mx-auto max-w-7xl">
          {activeTab === "library" ? <LibraryPanel spaceId={spaceId} pins={space.pins} refreshSpace={refreshSpace} openReader={openReader} confirm={confirm} memorySlot={memorySlot} /> : null}
          {activeTab === "chat" ? <ChatPanel spaceId={spaceId} pins={space.pins} openReader={openReader} memorySlot={memorySlot} prefill={chatPrefill} focus={chatFocus} /> : null}
          {activeTab === "compare" ? <ComparePanel spaceId={spaceId} pins={space.pins} memorySlot={memorySlot} /> : null}
          {activeTab === "notes" ? <NotesPanel spaceId={spaceId} pins={space.pins} openReader={openReader} memorySlot={memorySlot} /> : null}
        </div>
      </main>

      {readerTarget ? <PaperReader spaceId={spaceId} target={readerTarget} onClose={() => setReaderTarget(null)} /> : null}
      {dialog}
    </div>
  );
}

/** Ids that appeared since the last settle, so newly pinned items can animate in. */
function useFreshIds(ids: string[]): Set<string> {
  const key = ids.join("|");
  const [known, setKnown] = useState(() => new Set(ids));
  useEffect(() => {
    const handle = window.setTimeout(() => setKnown(new Set(key ? key.split("|") : [])), 700);
    return () => window.clearTimeout(handle);
  }, [key]);
  return useMemo(() => new Set(ids.filter((id) => !known.has(id))), [ids, known]);
}

function PinnedPapers({ pins, onUnpin, onOpen }: { pins: Pin[]; onUnpin: (paper: Pin) => Promise<void>; onOpen?: (paperId: string) => void }) {
  const fresh = useFreshIds(pins.map((pin) => pin.id));
  // The list scrolls internally so a long pin list never stretches the page.
  return <section className="mt-8 flex min-h-0 flex-1 flex-col" aria-label="Pinned papers">
    <h2 className="eyebrow mb-3 flex items-center justify-between">Pinned papers<span className="rounded-full bg-linen px-2 py-0.5 text-[11px] tracking-normal text-muted">{pins.length}</span></h2>
    <div className="-mr-2 max-h-[29rem] min-h-0 flex-1 space-y-3 overflow-y-auto pr-2">
      {pins.length === 0 ? <p className="text-sm text-muted">Search the library to pin papers into this space.</p> : pins.map((paper) => <div key={paper.id} className={cn("rounded-2xl border border-line bg-white/70 p-3", fresh.has(paper.id) && "animate-pin-in")}>
        <button className="line-clamp-2 text-left text-sm font-medium hover:text-indigo-deep" onClick={() => onOpen?.(paper.id)}>{paper.title}</button>
        <div className="mt-2 flex items-center justify-between text-xs text-muted"><span>{paper.year ?? paper.venue ?? "Paper"}</span><button className="hover:text-rose" onClick={() => void onUnpin(paper)} aria-label={`Unpin ${paper.title}`}><Trash2 className="h-4 w-4" /></button></div>
      </div>)}
    </div>
  </section>;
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

/** Client-side pin progress. PINNING is the optimistic state before the server confirms. */
type PinJob = { status: string; paper_id?: string; message?: string | null };
const PIN_CONCURRENCY = 3;

function LibraryPanel({ spaceId, pins, refreshSpace, openReader, confirm, memorySlot }: { spaceId: string; pins: Pin[]; refreshSpace: () => Promise<void>; openReader: (target: ReaderTarget) => void; confirm: Confirm; memorySlot: ReactNode }) {
  const [query, setQuery] = useState("");
  const [includeWeb, setIncludeWeb] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [webResults, setWebResults] = useState<SearchResult[]>([]);
  const [health, setHealth] = useState<SourceHealth[]>([]);
  const [loading, setLoading] = useState(false);
  const [jobs, setJobs] = useState<Record<string, PinJob>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkPinning, setBulkPinning] = useState(false);
  const [domainTags, setDomainTags] = useState<DomainTag[]>([]);
  const refreshTimer = useRef<number | null>(null);

  useEffect(() => { api.domainTags().then(setDomainTags).catch(() => setDomainTags([])); }, []);
  useEffect(() => () => { if (refreshTimer.current) window.clearTimeout(refreshTimer.current); }, []);

  const activeTags = queryTags(query);
  const activeSet = new Set(activeTags);
  const fragment = /#([A-Za-z0-9_-]*)$/.exec(query);
  const visibleTags = fragment?.[1]
    ? domainTags.filter((tag) => tag.tag.toLowerCase().includes(fragment[1].toLowerCase()) || tag.label.toLowerCase().includes(fragment[1].toLowerCase()))
    : domainTags;

  // Coalesce refreshes when several pins land at once (bulk pinning).
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => { refreshTimer.current = null; void refreshSpace(); }, 250);
  }, [refreshSpace]);

  // One poller for every paper still indexing, instead of one interval per pin.
  const indexingIds = [...new Set(Object.values(jobs).filter((job) => job.paper_id && job.status !== "PINNING" && job.status !== "ERROR" && !isTerminalStatus(job.status)).map((job) => job.paper_id as string))].sort().join(",");
  useEffect(() => {
    if (!indexingIds) return;
    const ids = indexingIds.split(",");
    const handle = window.setInterval(async () => {
      const statuses = await Promise.all(ids.map((id) => api.paperStatus(id).then((status) => ({ ...status, paper_id: id })).catch(() => ({ status: "FAILED", paper_id: id }))));
      const byId = new Map(statuses.map((status) => [status.paper_id, status.status]));
      setJobs((prev) => Object.fromEntries(Object.entries(prev).map(([key, job]) => [key, job.paper_id && byId.has(job.paper_id) ? { ...job, status: byId.get(job.paper_id) as string } : job])));
      if (statuses.some((status) => isTerminalStatus(status.status))) scheduleRefresh();
    }, 2500);
    return () => window.clearInterval(handle);
  }, [indexingIds, scheduleRefresh]);

  async function search(event: FormEvent) { event.preventDefault(); if (!query.trim()) return; setLoading(true); setSelected([]); try { const response = await api.search(spaceId, query.trim(), includeWeb); setResults(response.results ?? []); setWebResults(response.web_results ?? []); setHealth(response.source_health ?? []); } finally { setLoading(false); } }

  async function pin(result: SearchResult) {
    const key = identity(result.paper);
    const isWeb = result.paper.source === "web";
    const url = result.paper.url || result.paper.pdf_url || "";
    if (isWeb && !url) return;
    // Optimistic: show the paper as pinned immediately; the server confirms in the background.
    setJobs((prev) => ({ ...prev, [key]: { status: "PINNING" } }));
    try {
      const job = isWeb ? await api.captureWeb(spaceId, url, result.paper.title) : await api.pinPaper(spaceId, result.paper, true);
      setJobs((prev) => ({ ...prev, [key]: { status: job.status, paper_id: job.paper_id, message: job.message } }));
      scheduleRefresh();
    } catch (err) {
      setJobs((prev) => ({ ...prev, [key]: { status: "ERROR", message: err instanceof ApiError ? err.message : "Could not pin this paper." } }));
    }
  }

  async function pinSelected() {
    const chosen = [...results, ...(includeWeb ? webResults : [])].filter((result) => selected.includes(identity(result.paper)));
    if (!chosen.length) return;
    setBulkPinning(true);
    setSelected([]);
    try { await mapWithConcurrency(chosen, PIN_CONCURRENCY, pin); } finally { setBulkPinning(false); }
  }

  const pinnedKeys = new Set(pins.flatMap((pin) => [pin.doi, pin.arxiv_id, pin.title?.toLowerCase()].filter(Boolean) as string[]));
  const isPinned = (paper: SearchResult["paper"]) => Boolean(
    (paper.doi && pinnedKeys.has(paper.doi)) ||
    (paper.arxiv_id && pinnedKeys.has(paper.arxiv_id)) ||
    (paper.title && pinnedKeys.has(paper.title.toLowerCase()))
  );
  const shownResults = [...results, ...(includeWeb ? webResults : [])];
  const selectableKeys = shownResults.filter((result) => {
    const job = jobs[identity(result.paper)];
    return !isPinned(result.paper) && (!job || job.status === "ERROR");
  }).map((result) => identity(result.paper));
  const selectedCount = selected.filter((key) => selectableKeys.includes(key)).length;

  const card = (result: SearchResult) => {
    const key = identity(result.paper);
    return <SearchResultCard key={`${result.paper.source}-${result.paper.title}`} result={result} pinned={isPinned(result.paper)} job={jobs[key]}
      selectable={selectableKeys.includes(key)} selected={selected.includes(key)} onSelect={(on) => setSelected((prev) => toggleOne(prev, key, on))}
      onPin={() => void pin(result)} />;
  };

  return <ModuleLayout asideFirstOnMobile
    header={<PanelHeader eyebrow="Discovery" title="Search and pin papers" text="Query scholarly sources, inspect source health, then attach papers to this space." />}
    aside={<PdfUpload spaceId={spaceId} refreshSpace={refreshSpace} openReader={(paperId) => openReader({ paperId })} />}
    asideTrailing={memorySlot}
    main={<>
      <form className="panel flex flex-col gap-3 p-4" onSubmit={(event) => void search(event)}>
        <div className="flex flex-col gap-3 sm:flex-row"><input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="#ml retrieval augmented generation" list="domain-tag-suggestions" /><button className="btn btn-primary" disabled={loading}>{loading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}Search</button></div>
        <div className="flex flex-wrap items-center gap-3 text-sm"><label className="inline-flex items-center gap-2 text-muted"><input type="checkbox" checked={includeWeb} onChange={(e) => setIncludeWeb(e.target.checked)} />Include web results</label>{query.trim() ? <a className="inline-flex items-center gap-1 text-indigo-deep hover:underline" href={scholarUrl(query)} target="_blank" rel="noreferrer"><GraduationCap className="h-4 w-4" />Open in Google Scholar</a> : null}</div>
        <datalist id="domain-tag-suggestions">{domainTags.map((tag) => <option key={tag.tag} value={tag.tag}>{tag.label}</option>)}</datalist>
        {activeTags.length ? <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Active domains</span>{activeTags.map((tag) => <button key={tag} type="button" className="rounded-full bg-indigo px-3 py-1 text-white shadow-sm" onClick={() => setQuery((value) => toggleQueryTag(value, tag))}>{tag}<X className="ml-1 inline h-3 w-3" /></button>)}</div> : null}
        <div className="max-h-28 overflow-y-auto pr-1"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Domain tags</p><div className="flex flex-wrap gap-2">{visibleTags.map((tag) => <button key={tag.tag} type="button" title={tag.description} className={cn("rounded-full border px-3 py-1.5 text-sm transition", activeSet.has(tag.tag.toLowerCase()) ? "border-indigo bg-indigo text-white" : "border-line bg-white text-muted hover:text-ink")} onClick={() => setQuery((value) => toggleQueryTag(value, tag.tag))}>{tag.tag} <span className="hidden sm:inline">{tag.label}</span></button>)}</div></div>
      </form>
      {health.filter((s) => s.status !== "ok" && s.status !== "healthy").map((s) => <p key={s.source} className="rounded-2xl border border-amber/20 bg-amber/10 p-3 text-sm text-amber">{s.source}: {s.error ?? s.status}</p>)}
      {shownResults.length && !loading ? <div className="panel sticky top-2 z-10 flex flex-wrap items-center gap-3 px-4 py-3">
        <SelectAllToggle checked={allSelected(selected, selectableKeys)} indeterminate={selectedCount > 0} disabled={!selectableKeys.length} onToggle={() => setSelected((prev) => toggleAll(prev, selectableKeys))} />
        <span className="text-sm text-muted">{selectedCount ? `${selectedCount} selected` : "Select papers to pin several at once"}</span>
        <div className="ml-auto flex gap-2">
          {selectedCount ? <button type="button" className="btn h-9 px-3" onClick={() => setSelected([])}>Clear</button> : null}
          <button type="button" className="btn btn-primary h-9 px-4" disabled={!selectedCount || bulkPinning} onClick={() => void pinSelected()}>{bulkPinning ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Pin selected{selectedCount ? ` (${selectedCount})` : ""}</button>
        </div>
      </div> : null}
      {loading ? <div className="grid gap-4">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-40" />)}</div> : <div className="space-y-6">
        <SearchSection title="Papers" count={results.length}>{results.map(card)}</SearchSection>
        {includeWeb && webResults.length ? <SearchSection title="From the web" count={webResults.length}>{webResults.map(card)}</SearchSection> : null}
      </div>}
      <PinnedLibrary spaceId={spaceId} pins={pins} refreshSpace={refreshSpace} openReader={(paperId) => openReader({ paperId })} confirm={confirm} />
    </>} />;
}

/** Pinned papers in the Library with multi-select removal. Every removal asks for confirmation. */
function PinnedLibrary({ spaceId, pins, refreshSpace, openReader, confirm }: { spaceId: string; pins: Pin[]; refreshSpace: () => Promise<void>; openReader: (paperId: string) => void; confirm: Confirm }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fresh = useFreshIds(pins.map((pin) => pin.id));
  const visible = pins.filter((pin) => !removing.includes(pin.id));
  const ids = visible.map((pin) => pin.id);
  const chosen = selected.filter((id) => ids.includes(id));

  async function remove(paperIds: string[]) {
    const titles = pins.filter((pin) => paperIds.includes(pin.id)).map((pin) => pin.title);
    if (!titles.length) return;
    const ok = await confirm(titles.length === 1
      ? { title: "Remove this paper?", message: `“${titles[0]}” will be unpinned from this space. Its notes stay in the Notes tab and you can pin it again later.`, confirmLabel: "Remove paper" }
      : { title: `Remove ${titles.length} papers?`, message: `${titles.length} papers will be unpinned from this space. Their notes stay in the Notes tab and you can pin them again later.`, confirmLabel: `Remove ${titles.length} papers` });
    if (!ok) return;
    setError(null);
    setRemoving((prev) => [...prev, ...paperIds]);
    setSelected((prev) => prev.filter((id) => !paperIds.includes(id)));
    try {
      await api.unpinPapers(spaceId, paperIds);
      await refreshSpace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove the selected papers.");
    } finally {
      setRemoving((prev) => prev.filter((id) => !paperIds.includes(id)));
    }
  }

  return <section className="panel p-5" aria-label="Pinned papers in this space">
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <h3 className="font-serif text-2xl">Pinned papers</h3><span className="rounded-full bg-linen px-3 py-1 text-xs text-muted">{visible.length}</span>
      {visible.length ? <div className="ml-auto flex flex-wrap items-center gap-3">
        <SelectAllToggle checked={allSelected(chosen, ids)} indeterminate={chosen.length > 0} onToggle={() => setSelected((prev) => toggleAll(prev, ids))} />
        <button type="button" className="btn h-9 px-3 text-rose" disabled={!chosen.length} onClick={() => void remove(chosen)}><Trash2 className="h-4 w-4" />Remove selected{chosen.length ? ` (${chosen.length})` : ""}</button>
      </div> : null}
    </div>
    {error ? <p role="alert" className="mb-3 rounded-2xl bg-rose/10 p-3 text-sm text-rose">{error}</p> : null}
    {visible.length === 0 ? <p className="text-sm text-muted">Search above or upload a PDF to pin papers into this space.</p> : <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
      {visible.map((paper) => <li key={paper.id} className={cn("flex items-start gap-3 rounded-2xl border border-line bg-paper p-3 transition", chosen.includes(paper.id) && "border-indigo/40 bg-indigo-soft/40", fresh.has(paper.id) && "animate-pin-in")}>
        <input type="checkbox" className="mt-1 h-4 w-4" checked={chosen.includes(paper.id)} onChange={(event) => setSelected((prev) => toggleOne(prev, paper.id, event.target.checked))} aria-label={`Select ${paper.title}`} />
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openReader(paper.id)}><span className="line-clamp-2 text-sm font-medium hover:text-indigo-deep">{paper.title}</span><span className="text-xs text-muted">{paper.year ?? paper.venue ?? shortId(paper.id)}</span></button>
        <button type="button" className="rounded-lg p-1 text-muted hover:text-rose" onClick={() => void remove([paper.id])} aria-label={`Remove ${paper.title}`}><Trash2 className="h-4 w-4" /></button>
      </li>)}
    </ul>}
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

const statusLabel: Record<string, string> = { QUEUED: "Queued for indexing", FETCHING: "Fetching PDF", PARSING: "Reading PDF", CHUNKING: "Splitting passages", EMBEDDING: "Embedding", PROFILING: "Profiling", READY: "Ready to cite", DEGRADED: "Abstract only", FAILED: "Indexing failed" };

function SearchResultCard({ result, pinned, job, selectable, selected, onSelect, onPin }: { result: SearchResult; pinned: boolean; job?: PinJob; selectable: boolean; selected: boolean; onSelect: (on: boolean) => void; onPin: () => void }) {
  const paper = result.paper;
  const isWeb = paper.source === "web";
  const url = paper.url || paper.pdf_url;
  const failedRequest = job?.status === "ERROR";
  const showPinned = (pinned || Boolean(job)) && !failedRequest;
  const indexing = job && job.status !== "ERROR" && job.status !== "PINNING" && !isTerminalStatus(job.status);
  return <article className={cn("paper-card p-5", isWeb && "border-indigo/30 bg-indigo-soft/20", job?.status === "PINNING" && "animate-pin-ring", selected && "border-indigo/50 ring-2 ring-indigo/20")}>
    <div className="flex flex-col gap-4 md:flex-row md:justify-between">
      <div className="flex min-w-0 gap-3">
        {selectable ? <input type="checkbox" className="mt-1.5 h-4 w-4 shrink-0" checked={selected} onChange={(event) => onSelect(event.target.checked)} aria-label={`Select ${paper.title}`} /> : null}
        <div className="min-w-0"><p className="mb-2 flex flex-wrap gap-2 text-xs"><span className={cn("rounded-full px-2 py-1", isWeb ? "bg-white text-indigo-deep" : "bg-indigo-soft text-indigo-deep")}>{isWeb ? <Globe className="mr-1 inline h-3 w-3" /> : null}{paper.source}</span>{isWeb && hostName(url) ? <span className="rounded-full bg-linen px-2 py-1 text-muted">{hostName(url)}</span> : null}{paper.year ? <span className="rounded-full bg-linen px-2 py-1 text-muted">{paper.year}</span> : null}{typeof result.score === "number" ? <span className="rounded-full bg-linen px-2 py-1 text-muted">score {result.score.toFixed(2)}</span> : null}</p><h3 className="font-serif text-2xl">{paper.title}</h3><p className="mt-1 text-sm text-muted">{isWeb ? hostName(url) : paper.authors?.join(", ") || paper.venue || "Unknown authors"}</p></div>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
        <div className="flex flex-wrap gap-2">
          {showPinned
            ? <span key={job?.status === "PINNING" ? "pinning" : "pinned"} className={cn("btn cursor-default border-indigo/40 bg-indigo-soft text-indigo-deep", job?.status === "PINNING" && "animate-pin-pop")} role="status"><Check className="h-4 w-4" />{isWeb ? "Saved" : "Pinned"}</span>
            : <button className="btn btn-primary" onClick={onPin}>{failedRequest ? "Retry" : isWeb ? "Save to space" : "Pin"}</button>}
          {isWeb ? null : <a className="btn" href={scholarUrl(paper.title)} target="_blank" rel="noreferrer"><GraduationCap className="h-4 w-4" />Scholar</a>}{isWeb && url ? <a className="btn" href={url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open page</a> : null}
        </div>
        {job && job.status !== "ERROR" ? <span className={cn("inline-flex items-center gap-1 text-xs", job.status === "FAILED" ? "text-rose" : job.status === "DEGRADED" ? "text-amber" : "text-muted")}>
          {job.status === "PINNING" || indexing ? <LoaderCircle className="h-3 w-3 animate-spin" /> : job.status === "READY" ? <CircleCheck className="h-3 w-3" /> : null}
          {job.status === "PINNING" ? "Saving to space…" : statusLabel[job.status] ?? job.status}
        </span> : null}
        {failedRequest ? <span role="alert" className="max-w-xs text-xs text-rose">{job?.message}</span> : null}
      </div>
    </div>
    <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted">{paper.abstract || result.rank_explanation || "No abstract available."}</p>{!isWeb && url ? <a className="mt-3 inline-flex items-center gap-1 text-sm text-indigo-deep hover:underline" href={url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open source</a> : null}
  </article>;
}

function ComparePanel({ spaceId, pins, memorySlot }: { spaceId: string; pins: Pin[]; memorySlot: ReactNode }) {
  const [selected, setSelected] = useState<string[]>(pins.slice(0, 2).map((p) => p.id));
  const [refresh, setRefresh] = useState(false);
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [report, setReport] = useState<ComparisonReport | null>(null);
  const [previous, setPrevious] = useState<ComparisonSummary[]>([]);
  const pinIds = pins.map((pin) => pin.id);
  // Ignore selections for papers that were unpinned since they were ticked.
  const chosen = selected.filter((id) => pinIds.includes(id));
  useEffect(() => { api.comparisons(spaceId).then((r) => setPrevious(asList(r))).catch(() => setPrevious([])); }, [spaceId]);
  async function run() { if (chosen.length < 2) return; setPendingSince(Date.now()); try { setReport(await api.compare(spaceId, chosen, refresh)); setPrevious(asList(await api.comparisons(spaceId))); } finally { setPendingSince(null); } }
  return <ModuleLayout
    header={<PanelHeader eyebrow="Synthesis" title="Compare pinned papers" text="Generate a matrix plus commonalities, contradictions and gaps. Comparisons can take up to 90 seconds locally." />}
    main={<div className="panel p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SelectAllToggle checked={allSelected(chosen, pinIds)} indeterminate={chosen.length > 0} disabled={!pins.length} onToggle={() => setSelected(toggleAll(chosen, pinIds))} />
        <span className="text-sm text-muted">{chosen.length} of {pins.length} selected{chosen.length < 2 ? " · pick at least 2" : ""}</span>
      </div>
      {pins.length === 0 ? <p className="text-sm text-muted">Pin papers in the Library to compare them.</p> : null}
      <div className="grid gap-3 md:grid-cols-2">{pins.map((paper) => <label key={paper.id} className={cn("flex items-start gap-3 rounded-2xl border border-line bg-paper p-3 transition", chosen.includes(paper.id) && "border-indigo/40 bg-indigo-soft/40")}><input type="checkbox" className="mt-1" checked={chosen.includes(paper.id)} onChange={(e) => setSelected(toggleOne(chosen, paper.id, e.target.checked))} /><span><strong className="block">{paper.title}</strong><small className="text-muted">{paper.year ?? paper.venue ?? shortId(paper.id)}</small></span></label>)}</div>
      <label className="mt-4 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />Refresh cached report</label>
      <button className="btn btn-primary mt-4" disabled={chosen.length < 2 || Boolean(pendingSince)} onClick={() => void run()}><Sparkles className="h-4 w-4" />Run comparison</button>
    </div>}
    aside={<>
      <RailCard title="Previous reports" icon={<History className="h-5 w-5 text-indigo-deep" />}>
        {previous.length === 0 ? <p className="text-sm text-muted">Reports you run appear here.</p> : <div className="max-h-80 space-y-2 overflow-y-auto pr-1">{previous.map((item) => <button key={item.id} className={cn("flex w-full items-center justify-between gap-2 rounded-2xl border border-line bg-paper p-3 text-left text-sm hover:border-indigo/40", report?.id === item.id && "border-indigo/40 bg-indigo-soft/40")} onClick={async () => setReport(await api.comparison(item.id))}><span>{dateLabel(item.generated_at)} · {item.paper_ids.length} papers</span><span>{typeof item.confidence === "number" ? `${Math.round(item.confidence * 100)}%` : "Open"}</span></button>)}</div>}
      </RailCard>
      {memorySlot}
    </>}
    footer={<>{pendingSince ? <LongOperation startedAt={pendingSince} label="Comparison agents are reviewing papers" /> : null}{report ? <ComparisonView report={report} pins={pins} /> : null}</>} />;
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
/** Max reader chunks the API returns; used when jumping to a cited passage that may sit deep in a paper. */
const READER_MAX_CHUNKS = 500;

function PaperReader({ spaceId, target, onClose }: { spaceId: string; target: ReaderTarget; onClose: () => void }) {
  const [content, setContent] = useState<PaperContent | null>(null);
  const [annotations, setAnnotations] = useState<Note[]>([]);
  const [active, setActive] = useState<Note | null>(null);
  const [selection, setSelection] = useState<SelectionAnchor | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const loadAnnotations = useCallback(async () => setAnnotations(asList(await api.annotations(spaceId, target.paperId))), [spaceId, target.paperId]);
  const focusChunkId = target.chunkId ?? null;

  useEffect(() => {
    setContent(null);
    setError(null);
    Promise.all([api.paperContent(target.paperId, spaceId, focusChunkId ? READER_MAX_CHUNKS : undefined), api.annotations(spaceId, target.paperId)])
      .then(([paperContent, notes]) => { setContent(paperContent); setAnnotations(asList(notes)); })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to open paper."));
  }, [spaceId, target.paperId, focusChunkId]);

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

  const focusedChunk = focusChunkId ? content?.chunks.find((chunk) => chunk.chunk_id === focusChunkId) ?? null : null;
  useEffect(() => {
    if (!focusedChunk) return;
    const timer = window.setTimeout(() => {
      document.querySelector(`[data-chunk-id="${CSS.escape(focusedChunk.chunk_id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusedChunk]);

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
        {content ? <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-indigo-soft px-2 py-1 text-indigo-deep">{content.paper.source ?? "paper"}</span><span className="rounded-full bg-linen px-2 py-1 text-muted">{content.paper.ingest_status ?? "UNKNOWN"}</span>{external ? <a className="rounded-full bg-white px-2 py-1 text-indigo-deep hover:underline" href={external} target="_blank" rel="noreferrer">{content.paper.local_pdf_available ? "Open original PDF" : "External link"}</a> : null}{focusedChunk ? <button type="button" className="rounded-full bg-amber/15 px-2 py-1 font-medium text-ink hover:underline" onClick={() => document.querySelector(`[data-chunk-id="${CSS.escape(focusedChunk.chunk_id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })}>Cited passage · {focusedChunk.section || "Section unknown"}{focusedChunk.page ? ` · p. ${focusedChunk.page}` : ""}</button> : null}</div> : null}
        {content && focusChunkId && !focusedChunk ? <p role="status" className="mt-3 rounded-2xl border border-amber/30 bg-amber/10 p-3 text-sm">The cited passage is no longer part of this paper&apos;s indexed text, so it cannot be highlighted.</p> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10">
        {error ? <p className="rounded-2xl bg-rose/10 p-4 text-rose">{error}</p> : null}
        {!content && !error ? <div className="skeleton h-96" /> : null}
        {content ? <div className="mx-auto max-w-3xl space-y-8">{content.chunks.length === 0 ? <p className="rounded-2xl border border-amber/30 bg-amber/10 p-4 text-sm text-ink">No extractable text is available for citations. {content.paper.local_pdf_available ? "Open the original PDF above; scanned pages need OCR before they can be cited." : "Try an accessible PDF or abstract."}</p> : null}{content.chunks.map((chunk) => <ReaderChunk key={chunk.chunk_id} chunk={chunk} annotations={annotations.filter((note) => note.chunk_id === chunk.chunk_id)} onOpen={setActive} focused={chunk.chunk_id === focusChunkId} focusQuote={chunk.chunk_id === focusChunkId ? target.quote : null} />)}</div> : null}
      </div>
      {selection ? <div className="fixed z-[60] w-72 -translate-x-1/2 rounded-2xl border border-line bg-white p-3 shadow-card" style={{ left: selection.x, top: Math.max(selection.y - 12, 12) }}><p className="mb-2 line-clamp-2 text-xs text-muted">“{selection.quote}”</p><div className="flex gap-2"><button className="btn btn-primary h-9 px-3" onClick={() => void saveAnchor("")}>Highlight</button><button className="btn h-9 px-3" onClick={() => setDraft((value) => value || " ")}>Add note</button></div>{draft ? <div className="mt-2"><textarea className="input min-h-24" value={draft.trimStart()} onChange={(e) => setDraft(e.target.value)} placeholder="Attach a note" /><button className="btn btn-primary mt-2 h-9 px-3" onClick={() => void saveAnchor(draft.trim())}>Save</button></div> : null}</div> : null}
      {active ? <AnnotationCard note={active} onClose={() => setActive(null)} onDelete={async () => { await api.deleteNote(active.id); setActive(null); await loadAnnotations(); }} onSave={async (value) => { const updated = await api.updateNote(active.id, value); setActive(updated); await loadAnnotations(); }} /> : null}
    </aside>
  </div>;
}

function ReaderChunk({ chunk, annotations, onOpen, focused = false, focusQuote }: { chunk: PaperContentChunk; annotations: Note[]; onOpen: (note: Note) => void; focused?: boolean; focusQuote?: string | null }) {
  const pieces: Array<{ text: string; start: number; note?: Note }> = [];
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
    if (start > cursor) pieces.push({ text: chunk.text.slice(cursor, start), start: cursor });
    pieces.push({ text: chunk.text.slice(start, end), start, note });
    cursor = end;
  }
  if (cursor < chunk.text.length) pieces.push({ text: chunk.text.slice(cursor), start: cursor });
  // The cited quote is marked inside plain text; existing annotation highlights keep priority.
  const cited = focused ? findQuoteRange(chunk.text, focusQuote) : null;
  function plain(text: string, start: number, key: string) {
    if (!cited) return <span key={key}>{text}</span>;
    const end = start + text.length;
    const from = Math.max(start, cited.start);
    const to = Math.min(end, cited.end);
    if (from >= to) return <span key={key}>{text}</span>;
    return <span key={key}>{text.slice(0, from - start)}<mark className="rounded bg-amber/35 px-0.5 text-ink ring-1 ring-amber/40">{text.slice(from - start, to - start)}</mark>{text.slice(to - start)}</span>;
  }
  return <section data-chunk-id={chunk.chunk_id} aria-current={focused ? "location" : undefined} className={cn("scroll-mt-28 rounded-3xl border border-transparent p-1 focus-within:border-indigo/30", focused && "animate-cite-flash border-amber/50 bg-amber/5 p-4 shadow-card")}><p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted">{focused ? <span className="rounded-full bg-amber/20 px-2 py-0.5 tracking-normal text-ink">Cited passage</span> : null}{chunk.section || "Section unknown"}{chunk.page ? ` · p. ${chunk.page}` : ""}</p><p data-chunk-body={chunk.chunk_id} className="whitespace-pre-wrap font-serif text-lg leading-9 text-ink">{pieces.map((piece, index) => {
    const note = piece.note;
    return note ? <button id={`annotation-${note.id}`} key={`${note.id}-${index}`} className="rounded bg-amber/30 px-0.5 text-left underline decoration-amber decoration-2 underline-offset-4 focus:outline-none focus:ring-2 focus:ring-amber" onClick={() => onOpen(note)} aria-label={`Highlight: ${note.anchor_quote || piece.text}`}>{piece.text}</button> : plain(piece.text, piece.start, `text-${index}`);
  })}</p></section>;
}

function AnnotationCard({ note, onClose, onDelete, onSave }: { note: Note; onClose: () => void; onDelete: () => Promise<void>; onSave: (content: string) => Promise<void> }) {
  const [value, setValue] = useState(note.content);
  useEffect(() => setValue(note.content), [note]);
  return <div className="absolute bottom-5 right-5 z-[70] w-[min(26rem,calc(100%-2.5rem))] rounded-3xl border border-line bg-white p-5 shadow-soft"><div className="mb-3 flex items-start justify-between gap-3"><div><p className="eyebrow mb-2">Annotation</p>{note.anchor_quote ? <blockquote className="rounded-2xl bg-amber/10 p-3 font-serif text-sm">“{note.anchor_quote}”</blockquote> : null}</div><button className="btn h-9 w-9 p-0" onClick={onClose} aria-label="Close annotation"><X className="h-4 w-4" /></button></div><textarea className="input min-h-28" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Highlight note (optional)" /><div className="mt-3 flex gap-2"><button className="btn btn-primary" onClick={() => void onSave(value)}><Check className="h-4 w-4" />Save</button><button className="btn text-rose" onClick={() => void onDelete()}><Trash2 className="h-4 w-4" />Delete</button></div></div>;
}

function NotesPanel({ spaceId, pins, openReader, memorySlot }: { spaceId: string; pins: Pin[]; openReader: (target: ReaderTarget) => void; memorySlot: ReactNode }) {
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
  return <ModuleLayout
    header={<PanelHeader eyebrow="Notebook" title="Notes and annotations" text="Write manual notes or generate structured paper notes locally." />}
    main={<>
      <div className="panel p-5"><div className="grid gap-4 md:grid-cols-2"><div><label className="mb-2 block text-sm font-medium" htmlFor="note">Markdown note</label><textarea id="note" className="input min-h-52" value={content} onChange={(e) => setContent(e.target.value)} placeholder="# Observation\nWhat stands out?" /><select className="input mt-3" value={paperId} onChange={(e) => setPaperId(e.target.value)}><option value="">Space-level note</option>{pins.map((pin) => <option key={pin.id} value={pin.id}>{pin.title}</option>)}</select><button className="btn btn-primary mt-3" onClick={() => void create()}><Plus className="h-4 w-4" />Save note</button></div><div className="rounded-2xl border border-line bg-paper p-4"><p className="eyebrow mb-3">Preview</p><Markdown content={content || "_Your preview will appear here._"} /></div></div></div>
      <div className="grid gap-4">{notes.map((note) => <article key={note.id} className="paper-card p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted">{note.source ?? "manual"} · {dateLabel(note.updated_at ?? note.created_at)} {note.paper_id ? `· ${pinTitles.get(note.paper_id) ?? shortId(note.paper_id)}` : ""}</p><div className="flex flex-wrap gap-2">{note.paper_id && note.chunk_id ? <button className="btn h-9 px-3" onClick={() => openReader({ paperId: note.paper_id as string, noteId: note.id })}>Open in paper</button> : null}<button type="button" className="btn h-9 px-3" disabled={!note.content.trim() && !note.anchor_quote?.trim()} onClick={() => setSharing({ id: note.id, source: { type: "note", id: note.id }, kind: "Saved note", text: note.content || note.anchor_quote || "", citation: note.paper_id ? pinTitles.get(note.paper_id) : undefined })}><Share2 className="h-4 w-4" />Share note</button><button className="btn h-9 px-3" onClick={() => setEditing((prev) => ({ ...prev, [note.id]: note.content }))}>Edit</button><button className="btn h-9 px-3 text-rose" onClick={async () => { await api.deleteNote(note.id); load(); }}><Trash2 className="h-4 w-4" /></button></div></div>{note.anchor_quote ? <blockquote className="mb-3 rounded-2xl border-l-4 border-amber bg-amber/10 p-3 font-serif text-sm">“{note.anchor_quote}”</blockquote> : null}{editing[note.id] !== undefined ? <div><textarea className="input min-h-44" value={editing[note.id]} onChange={(e) => setEditing((prev) => ({ ...prev, [note.id]: e.target.value }))} /><button className="btn btn-primary mt-3" onClick={async () => { await api.updateNote(note.id, editing[note.id]); setEditing((prev) => { const next = { ...prev }; delete next[note.id]; return next; }); load(); }}><Check className="h-4 w-4" />Update</button></div> : note.content ? <Markdown content={note.content} /> : <p className="text-sm text-muted">Highlight only.</p>}</article>)}</div>
      {sharing ? <SharePreview key={sharing.id} item={sharing} onClose={() => setSharing(null)} /> : null}
    </>}
    aside={<>
      <RailCard title="Auto notes" icon={<Sparkles className="h-5 w-5 text-indigo-deep" />}>
        <p className="mb-3 text-sm text-muted">Generate structured notes (summary, contributions, methodology, results, limitations) locally. Usually 10&ndash;40 seconds.</p>
        <label className="mb-3 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={refreshAuto} onChange={(e) => setRefreshAuto(e.target.checked)} /> Regenerate if a note already exists</label>
        {pins.length === 0 ? <p className="text-sm text-muted">Pin papers to generate notes.</p> : null}
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">{pins.map((pin) => { const busy = generating === pin.id; return <button key={pin.id} className="btn w-full justify-start text-left" disabled={Boolean(generating)} title={`Generate notes for ${pin.title}`} onClick={async () => { setGenerating(pin.id); try { await api.autoNote(spaceId, pin.id, refreshAuto); await load(); } finally { setGenerating(null); } }}>{busy ? <RefreshCw className="h-4 w-4 shrink-0 animate-spin" /> : <Sparkles className="h-4 w-4 shrink-0" />}<span className="truncate">{busy ? "Generating notes…" : pin.title}</span></button>; })}</div>
        {generating ? <p className="mt-3 text-sm text-muted">Reading the paper and drafting notes locally — this can take up to a minute.</p> : null}
      </RailCard>
      {memorySlot}
    </>} />;
}

function CommandPalette({ spaceId, onOpenChat }: { spaceId: string; onOpenChat: (sessionId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ContentHit[]>([]);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setOpen(true); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  useEffect(() => { if (!open || query.trim().length < 2) { setHits([]); return; } const handle = window.setTimeout(() => { api.searchContent(spaceId, query.trim()).then((r) => setHits(asList(r))).catch(() => setHits([])); }, 250); return () => window.clearTimeout(handle); }, [open, query, spaceId]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 bg-ink/20 p-4 backdrop-blur-sm" onClick={() => setOpen(false)}><div className="mx-auto mt-20 max-w-2xl rounded-3xl border border-line bg-paper p-4 shadow-soft" onClick={(e) => e.stopPropagation()}><div className="flex items-center gap-3"><Search className="h-5 w-5 text-muted" /><input autoFocus className="w-full bg-transparent py-3 outline-none" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes and turns?" /><button className="btn h-9 w-9 p-0" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button></div><div className="mt-3 max-h-96 overflow-auto space-y-2">{hits.map((hit) => {
    const body = <><span className="text-xs uppercase tracking-widest text-indigo-deep">{hit.type}</span><p className="mt-1 text-sm text-muted">{hit.snippet}</p></>;
    return hit.type === "turn" && hit.session_id
      ? <button key={`${hit.type}-${hit.id}`} type="button" className="block w-full rounded-2xl border border-line bg-white p-3 text-left hover:border-indigo/40" onClick={() => { onOpenChat(hit.session_id as string); setOpen(false); }}>{body}</button>
      : <div key={`${hit.type}-${hit.id}`} className="rounded-2xl border border-line bg-white p-3">{body}</div>;
  })}</div></div></div>;
}

function WorkspaceShellSkeleton() { return <main className="min-h-screen p-8"><div className="mx-auto max-w-6xl"><div className="skeleton mb-6 h-14 w-72" /><div className="panel p-6"><div className="skeleton h-96" /></div></div></main>; }
