"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, ChevronsDownUp, Layers, LoaderCircle, MessageSquarePlus, Pin } from "lucide-react";
import { api, ApiError } from "@/lib/api/client";
import { canCompress, neighborSession, presentMentions, sortSessions, summarizedCount } from "@/features/chat/chat-sessions";
import type { ChatResponse, ChatSession, Citation, Pin as PinnedPaper, ReaderTarget, SessionMention, Turn } from "@/lib/types";
import { cn, dateLabel } from "@/lib/utils";
import { LongOperation } from "./long-operation";
import { Markdown } from "@/components/ui/markdown";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyInset, ModuleLayout, PanelHeader } from "@/components/ui/module-layout";
import { ChatComposer } from "./chat-composer";
import { ChatSessionList, type SessionView } from "./chat-session-list";
import { ChatTurn, CitationPopover } from "./chat-turn";

const lastSessionKey = (spaceId: string) => `r-space:chat-session:${spaceId}`;
const errorText = (err: unknown, fallback: string) => err instanceof ApiError || err instanceof Error ? err.message.replace(/^"|"$/g, "") : fallback;

export interface ChatPrefill { text: string; nonce: number }
export interface ChatFocus { sessionId: string; nonce: number }

export function ChatPanel({ spaceId, pins, openReader, memorySlot, prefill, focus }: {
  spaceId: string;
  pins: PinnedPaper[];
  openReader: (target: ReaderTarget) => void;
  memorySlot?: ReactNode;
  prefill?: ChatPrefill | null;
  focus?: ChatFocus | null;
}) {
  const paperTitles = useMemo(() => new Map(pins.map((pin) => [pin.id, pin.title])), [pins]);
  const { confirm, dialog } = useConfirm();
  const [catalog, setCatalog] = useState<ChatSession[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [view, setView] = useState<SessionView>("active");
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChatSession[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [turnsBySession, setTurnsBySession] = useState<Record<string, Turn[]>>({});
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [question, setQuestion] = useState("");
  const [mentions, setMentions] = useState<SessionMention[]>([]);
  const [pending, setPending] = useState<{ sessionId: string; since: number } | null>(null);
  const [lastMeta, setLastMeta] = useState<Record<string, ChatResponse>>({});
  const [showFull, setShowFull] = useState<Record<string, boolean>>({});
  const [compressing, setCompressing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Guards against a double Enter sending twice before `pending` re-renders.
  const sending = useRef(false);

  const refreshCatalog = useCallback(async () => {
    const all = await api.chatSessions(spaceId, "all");
    setCatalog(all);
    return all;
  }, [spaceId]);

  useEffect(() => {
    let cancelled = false;
    setCatalogLoaded(false);
    refreshCatalog().then((all) => {
      if (cancelled) return;
      const remembered = window.localStorage.getItem(lastSessionKey(spaceId));
      const restored = all.find((session) => session.id === remembered) ?? sortSessions(all.filter((session) => !session.archived))[0];
      setActiveId(restored?.id ?? null);
      if (restored?.archived) setView("archived");
    }).catch((err: unknown) => { if (!cancelled) setError(errorText(err, "Could not load chats.")); })
      .finally(() => { if (!cancelled) setCatalogLoaded(true); });
    return () => { cancelled = true; };
  }, [refreshCatalog, spaceId]);

  useEffect(() => {
    if (!catalogLoaded) return;
    if (activeId) window.localStorage.setItem(lastSessionKey(spaceId), activeId);
    else window.localStorage.removeItem(lastSessionKey(spaceId));
  }, [activeId, catalogLoaded, spaceId]);

  // Server-side search covers titles and message text; debounce keystrokes.
  useEffect(() => {
    const q = query.trim();
    if (!q) { setSearchResults(null); setSearching(false); return; }
    setSearching(true);
    const handle = window.setTimeout(() => {
      api.chatSessions(spaceId, view, q).then(setSearchResults).catch(() => setSearchResults([])).finally(() => setSearching(false));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [query, spaceId, view, catalog]);

  const activeSession = catalog.find((session) => session.id === activeId) ?? null;
  const visibleSessions = useMemo(
    () => searchResults ?? sortSessions(catalog.filter((session) => session.archived === (view === "archived"))),
    [catalog, searchResults, view],
  );
  const archivedCount = catalog.filter((session) => session.archived).length;
  const turns = useMemo(() => (activeId ? turnsBySession[activeId] ?? [] : []), [activeId, turnsBySession]);
  const cachedActive = activeId ? activeId in turnsBySession : true;

  useEffect(() => {
    if (!activeId || cachedActive) return;
    let cancelled = false;
    setLoadingTurns(true);
    api.chatSessionTurns(activeId)
      .then((loaded) => { if (!cancelled) setTurnsBySession((prev) => ({ ...prev, [activeId]: loaded })); })
      .catch((err: unknown) => { if (!cancelled) setError(errorText(err, "Could not load this chat.")); })
      .finally(() => { if (!cancelled) setLoadingTurns(false); });
    return () => { cancelled = true; };
  }, [activeId, cachedActive]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeId, turns.length, pending, showFull]);

  useEffect(() => {
    if (!prefill) return;
    setQuestion(prefill.text);
    setMentions([]);
    window.requestAnimationFrame(() => document.getElementById("question")?.focus());
  }, [prefill]);

  const selectSession = useCallback((id: string | null) => {
    setActiveId(id);
    setError(null);
    setMentions([]);
    const target = catalog.find((session) => session.id === id);
    if (target && !query) setView(target.archived ? "archived" : "active");
  }, [catalog, query]);

  useEffect(() => {
    if (!focus || !catalogLoaded) return;
    selectSession(focus.sessionId);
    // Only react to a new focus request, not to catalog changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, catalogLoaded]);

  const navigate = useCallback((direction: -1 | 1) => {
    const next = neighborSession(visibleSessions, activeId, direction);
    if (next) selectSession(next);
  }, [activeId, selectSession, visibleSessions]);
  const previousId = neighborSession(visibleSessions, activeId, -1);
  const nextId = neighborSession(visibleSessions, activeId, 1);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      navigate(event.key === "ArrowUp" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  function startNewChat() {
    setActiveId(null);
    setView("active");
    setQuestion("");
    setMentions([]);
    setError(null);
    window.requestAnimationFrame(() => document.getElementById("question")?.focus());
  }

  function upsertSession(session: ChatSession) {
    setCatalog((prev) => prev.some((item) => item.id === session.id) ? prev.map((item) => item.id === session.id ? session : item) : [session, ...prev]);
    setSearchResults((prev) => prev?.map((item) => item.id === session.id ? { ...session, match: item.match } : item) ?? null);
  }

  async function submit(raw: string = question, chosenMentions: SessionMention[] = mentions) {
    const text = raw.trim();
    if (!text || pending || sending.current || activeSession?.archived) return;
    sending.current = true;
    const sent = presentMentions(text, chosenMentions);
    setQuestion("");
    setMentions([]);
    setError(null);
    let sessionId = activeId;
    const optimistic: Turn = { id: `local-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString(), citations: [], mentions: sent };
    try {
      if (!sessionId) {
        const created = await api.createChatSession(spaceId);
        upsertSession(created);
        sessionId = created.id;
        setTurnsBySession((prev) => ({ ...prev, [created.id]: [] }));
        setActiveId(created.id);
      }
      const target = sessionId;
      setTurnsBySession((prev) => ({ ...prev, [target]: [...(prev[target] ?? []), optimistic] }));
      setPending({ sessionId: target, since: Date.now() });
      const response = await api.chat(spaceId, text, { sessionId: target, mentionedSessionIds: sent.map((mention) => mention.id) });
      const assistant: Turn = { id: response.turn_id, role: "assistant", content: response.answer, citations: response.citations, created_at: new Date().toISOString(), session_id: target };
      setTurnsBySession((prev) => ({ ...prev, [target]: [...(prev[target] ?? []), assistant] }));
      setLastMeta((prev) => ({ ...prev, [response.turn_id]: response }));
      await refreshCatalog().catch(() => undefined);
    } catch (err) {
      // Put the draft back so nothing typed is lost; drop the unsent optimistic bubble.
      if (sessionId) setTurnsBySession((prev) => ({ ...prev, [sessionId as string]: (prev[sessionId as string] ?? []).filter((turn) => turn.id !== optimistic.id) }));
      setQuestion(text);
      setMentions(sent);
      setError(errorText(err, "The local model could not answer right now."));
    } finally {
      sending.current = false;
      setPending(null);
    }
  }

  async function mutate(session: ChatSession, update: Parameters<typeof api.updateChatSession>[1]) {
    setBusyId(session.id);
    setError(null);
    try {
      const updated = await api.updateChatSession(session.id, update);
      upsertSession(updated);
      return updated;
    } catch (err) {
      setError(errorText(err, "Could not update this chat."));
      return null;
    } finally {
      setBusyId(null);
    }
  }

  const actions = {
    onSelect: (id: string) => selectSession(id),
    onNew: startNewChat,
    onRename: async (id: string, title: string) => { const session = catalog.find((item) => item.id === id); if (session) await mutate(session, { title }); },
    onTogglePin: async (session: ChatSession) => { await mutate(session, { pinned: !session.pinned }); },
    onToggleArchive: async (session: ChatSession) => {
      const archiving = !session.archived;
      const leaving = session.id === activeId ? neighborSession(visibleSessions, activeId, 1) ?? neighborSession(visibleSessions, activeId, -1) : activeId;
      const updated = await mutate(session, { archived: archiving });
      if (!updated) return;
      if (query) setSearchResults((prev) => prev?.filter((item) => item.id !== session.id) ?? null);
      if (session.id !== activeId) return;
      // Archiving moves on to a neighbouring chat; unarchiving keeps the chat open to continue it.
      if (archiving) { if (!query) setActiveId(leaving); } else setView("active");
    },
    onDelete: async (session: ChatSession) => {
      const ok = await confirm({ title: "Delete this chat?", message: `“${session.title}” and all of its ${session.turn_count} messages will be permanently deleted. This cannot be undone.`, confirmLabel: "Delete chat" });
      if (!ok) return;
      setBusyId(session.id);
      try {
        await api.deleteChatSession(session.id);
        const fallback = neighborSession(visibleSessions, session.id, 1) ?? neighborSession(visibleSessions, session.id, -1);
        setCatalog((prev) => prev.filter((item) => item.id !== session.id));
        setSearchResults((prev) => prev?.filter((item) => item.id !== session.id) ?? null);
        setTurnsBySession((prev) => { const next = { ...prev }; delete next[session.id]; return next; });
        if (session.id === activeId) setActiveId(fallback);
      } catch (err) {
        setError(errorText(err, "Could not delete this chat."));
      } finally {
        setBusyId(null);
      }
    },
  };

  async function compress() {
    if (!activeSession) return;
    setCompressing(activeSession.id);
    setError(null);
    try {
      upsertSession(await api.compressChatSession(activeSession.id));
      setShowFull((prev) => ({ ...prev, [activeSession.id]: false }));
    } catch (err) {
      setError(errorText(err, "Could not compress this conversation."));
    } finally {
      setCompressing(null);
    }
  }

  const covered = summarizedCount(activeSession, turns);
  const expanded = activeId ? Boolean(showFull[activeId]) : false;
  const shownTurns = covered && !expanded ? turns.slice(covered) : turns;
  const compressible = canCompress(activeSession);
  const isPendingHere = pending && pending.sessionId === activeId;
  const mentionCandidates = useMemo(() => sortSessions(catalog.filter((session) => session.id !== activeId && session.turn_count > 0)), [catalog, activeId]);

  const conversation = <div className="panel flex flex-col p-4 md:p-6">
    <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-line pb-4">
      <div className="flex items-center gap-1">
        <button type="button" className="btn h-9 w-9 p-0" onClick={() => navigate(-1)} disabled={!previousId} aria-label="Previous chat" title="Previous chat (Alt+↑)"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className="btn h-9 w-9 p-0" onClick={() => navigate(1)} disabled={!nextId} aria-label="Next chat" title="Next chat (Alt+↓)"><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 truncate font-serif text-2xl">{activeSession?.pinned ? <Pin className="h-4 w-4 shrink-0 fill-current text-indigo-deep" aria-label="Pinned" /> : null}<span className="truncate">{activeSession?.title ?? "New chat"}</span></h3>
        <p className="text-xs text-muted">{activeSession ? `${activeSession.turn_count} messages · updated ${dateLabel(activeSession.updated_at)}` : "Start a fresh conversation — existing chats stay untouched."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {compressible ? <button type="button" className="btn h-9 px-3" onClick={() => void compress()} disabled={Boolean(compressing) || Boolean(pending)} title="Summarise older messages for easier review">
          {compressing === activeId ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}{activeSession?.summary ? "Update summary" : "Compress"}
        </button> : null}
        <button type="button" className="btn h-9 px-3" onClick={startNewChat}><MessageSquarePlus className="h-4 w-4" />New chat</button>
      </div>
    </div>
    {activeSession?.archived ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber/30 bg-amber/10 p-3 text-sm">
      <span className="flex items-center gap-2"><Archive className="h-4 w-4" />This chat is archived. Unarchive it to continue the conversation.</span>
      <button type="button" className="btn h-8 px-3" onClick={() => void actions.onToggleArchive(activeSession)}><ArchiveRestore className="h-4 w-4" />Unarchive</button>
    </div> : null}
    <div ref={scrollRef} className="min-h-[18rem] flex-1 space-y-5 overflow-y-auto pr-1 xl:max-h-[calc(100vh-24rem)] max-h-[65vh]" aria-live="polite">
      {loadingTurns && !cachedActive ? <div className="space-y-3"><div className="skeleton h-20" /><div className="skeleton h-32" /></div> : null}
      {covered && activeSession?.summary ? <CompressedSummary summary={activeSession.summary} count={activeSession.summary_turn_count} expanded={expanded} updatedAt={activeSession.summary_updated_at}
        onToggle={() => activeId && setShowFull((prev) => ({ ...prev, [activeId]: !prev[activeId] }))} /> : null}
      {!loadingTurns && turns.length === 0 && !isPendingHere ? <EmptyInset title={activeSession ? "No messages in this chat" : "Start a new chat"} text="Ask a question that can be answered from your pinned papers. Type @ to reference another chat." /> : null}
      {shownTurns.map((turn) => <ChatTurn key={turn.id} turn={turn} meta={lastMeta[turn.id]} onCitation={setActiveCitation} onOpenSession={(id) => selectSession(id)} />)}
      {isPendingHere ? <LongOperation startedAt={pending.since} label="Local agents are thinking" /> : null}
    </div>
    {error ? <p role="alert" className="mt-4 rounded-2xl bg-rose/10 p-3 text-sm text-rose">{error}</p> : null}
    {pending && !isPendingHere ? <p className="mt-4 text-xs text-muted">Another chat is still waiting for an answer; you can send once it finishes.</p> : null}
    <div className="mt-5">
      <ChatComposer value={question} onChange={setQuestion} mentions={mentions} onMentionsChange={setMentions} candidates={mentionCandidates}
        disabled={Boolean(activeSession?.archived)} busy={Boolean(pending)} onSubmit={(text, chosen) => void submit(text, chosen)}
        placeholder={activeSession?.archived ? "Unarchive this chat to reply" : "What does the evidence say about…?"} />
    </div>
  </div>;

  return <>
    <ModuleLayout asideFirstOnMobile
      header={<PanelHeader eyebrow="Grounded Q&A" title="Ask the pinned papers" text="Answers are generated locally and checked by a peer-review loop before they appear. Keep separate chats per line of inquiry." />}
      main={conversation}
      aside={<ChatSessionList sessions={visibleSessions} activeId={activeId} view={view} onViewChange={(next) => { setView(next); }} query={query} onQueryChange={setQuery}
          searching={searching || !catalogLoaded} archivedCount={archivedCount} busyId={busyId} actions={actions} />}
      asideTrailing={memorySlot} />
    {activeCitation ? <CitationPopover citation={activeCitation} onClose={() => setActiveCitation(null)} paperTitles={paperTitles} onOpenPaper={openReader} /> : null}
    {dialog}
  </>;
}

function CompressedSummary({ summary, count, expanded, updatedAt, onToggle }: { summary: string; count: number; expanded: boolean; updatedAt?: string | null; onToggle: () => void }) {
  return <section className="rounded-3xl border border-indigo/25 bg-indigo-soft/40 p-5">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-indigo-deep"><Layers className="h-4 w-4" />Summary of {count} earlier messages{updatedAt ? ` · ${dateLabel(updatedAt)}` : ""}</p>
      <button type="button" className="btn h-8 px-3 text-xs" onClick={onToggle} aria-expanded={expanded}>{expanded ? <><ChevronsDownUp className="h-3.5 w-3.5" />Collapse to summary</> : "Show full conversation"}</button>
    </div>
    <div className={cn("text-sm", expanded && "opacity-80")}><Markdown content={summary} /></div>
  </section>;
}
