export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface ApiList<T> { value: T[]; Count?: number }
export type ListResponse<T> = T[] | ApiList<T>;

export interface ComponentHealth { status: string; detail?: string | null; status_code?: number | null }
/** The API returns a map of component name -> health, with no top-level status field. */
export type HealthStatus = Record<string, ComponentHealth>;
export interface ModelInfo { [key: string]: unknown }

export interface Pin { id: string; title: string; doi?: string | null; arxiv_id?: string | null; year?: number | null; venue?: string | null }
export interface SpaceSummary { id: string; name: string; status?: string; pin_count?: number; pins?: Pin[]; memory_summary?: string | null; updated_at?: string | null; created_at?: string | null }
export interface SpaceDetail extends SpaceSummary { pins: Pin[]; memory_summary?: string | null }

export interface Citation { chunk_id: string; quote?: string | null; claim_text?: string | null; match_score?: number | null; paper_id?: string | null; page?: number | string | null; section?: string | null }
export interface SessionMention { id: string; title: string }
export interface Turn { id: string; role: "user" | "assistant" | string; content: string; created_at?: string; citations?: Citation[]; session_id?: string | null; mentions?: SessionMention[] }
export interface ChatResponse { turn_id: string; answer: string; citations: Citation[]; confidence?: number | null; iterations?: number | null; verified?: boolean | null; low_confidence_warning?: string | null; verification_url?: string | null; session_id?: string | null }
export type ChatSessionStatus = "active" | "archived" | "all";
export interface ChatSession { id: string; space_id: string; title: string; pinned: boolean; archived: boolean; summary?: string | null; summary_turn_count: number; summary_updated_at?: string | null; turn_count: number; last_message?: string | null; match?: string | null; created_at?: string | null; updated_at?: string | null }
export interface ChatSessionUpdate { title?: string; pinned?: boolean; archived?: boolean }
/** What the paper reader should open: a paper, optionally focused on a note or a cited passage. */
export interface ReaderTarget { paperId: string; noteId?: string; chunkId?: string | null; quote?: string | null }

export interface RawPaperRecord { source: string; title: string; authors?: string[]; year?: number | null; venue?: string | null; abstract?: string | null; doi?: string | null; arxiv_id?: string | null; pmid?: string | null; openalex_id?: string | null; citation_count?: number | null; oa_status?: string | null; pdf_url?: string | null; url?: string | null; raw_payload?: JsonValue }
export interface SearchResult { paper: RawPaperRecord; score?: number | null; rank_explanation?: string | null }
export interface SourceHealth { source: string; status: string; error?: string | null; retry_after_seconds?: number | null; cached?: boolean }
export interface SearchResponse { results: SearchResult[]; web_results?: SearchResult[]; source_health?: SourceHealth[] }
export interface DomainTag { tag: string; label: string; aliases?: string[]; description?: string }
export interface IngestJob { job_id?: string; paper_id: string; status: string; message?: string | null }
export interface PaperStatus { paper_id?: string; status: string; message?: string | null; progress?: number | null }

export interface ComparisonSummary { id: string; paper_ids: string[]; confidence?: number | null; generated_at?: string | null }
export interface ComparisonMatrixRow { dimension: string; cells: Record<string, JsonValue | undefined> }
export interface ComparisonMatrix { dimensions?: string[]; rows: ComparisonMatrixRow[] }
export interface ComparisonReport extends ComparisonSummary { matrix?: ComparisonMatrix; commonalities?: JsonValue; contradictions?: JsonValue; gaps?: JsonValue; verified?: boolean | null; paper_labels?: Record<string, string>; generated_at?: string | null }

export interface Note { id: string; space_id?: string; paper_id?: string | null; content: string; source?: string | null; chunk_id?: string | null; anchor_quote?: string | null; anchor_start?: number | null; anchor_end?: number | null; color?: string | null; created_at?: string; updated_at?: string }
export interface NoteCreate { paper_id?: string | null; content: string; chunk_id?: string | null; anchor_quote?: string | null; anchor_start?: number | null; anchor_end?: number | null; color?: string | null }
export interface PaperContentChunk { chunk_id: string; ordinal: number; section?: string | null; page?: number | null; text: string }
export interface PaperContentMeta { id: string; title: string; authors: string[]; year?: number | null; venue?: string | null; doi?: string | null; arxiv_id?: string | null; source?: string | null; url?: string | null; pdf_url?: string | null; local_pdf_available?: boolean; ingest_status?: string | null }
export interface PaperContent { paper: PaperContentMeta; chunks: PaperContentChunk[] }
export interface Memory { space_id?: string; rolling_summary?: string | null; findings?: string[]; open_questions?: string[]; updated_at?: string | null }
export interface ContentHit { type: "turn" | "note" | string; id: string; snippet: string; created_at?: string | null; session_id?: string | null }

export interface ClaimFinding { claim_id?: string; claim_text?: string; status?: string; cited_chunk_ids?: string[]; evidence_quote?: string | null; issue?: string | null; suggested_correction?: string | null }
export interface Verdict { verdict?: string; overall_score?: number | null; claims?: ClaimFinding[]; global_feedback?: string | null }
export interface VerificationIteration { iteration: number; draft_text?: string | null; verdict?: Verdict | null; action_taken?: string | null; latency_ms?: number | null }
export interface VerificationTrail { turn_id: string; iterations: VerificationIteration[] }
