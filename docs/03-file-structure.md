# Research Assistant — Complete File / Repository Structure

**Version:** 1.0
Monorepo layout. Backend = Python (FastAPI + LangGraph). Frontend = Next.js/TypeScript.
Phase-3 verification-loop components are marked **[P3]**.

---

## 1. Top Level

```
research-assistant/
├── README.md
├── LICENSE
├── .gitignore
├── .env.example
├── Makefile                          # dev shortcuts: up, down, test, eval, lint, migrate
├── docker-compose.yml                # full local stack
├── docker-compose.gpu.yml            # GPU overrides for Ollama
├── docs/
├── backend/
├── frontend/
├── infra/
├── evaluation/
├── scripts/
└── data/                             # gitignored local artefacts
```

---

## 2. docs/

```
docs/
├── 01-requirements.md                # functional + non-functional requirements
├── 02-architecture.md                # architectural analysis
├── 03-file-structure.md              # this document
├── adr/                              # architecture decision records
│   ├── ADR-001-langgraph-orchestration.md
│   ├── ADR-002-ollama-self-hosted.md
│   ├── ADR-003-qdrant-vector-store.md
│   ├── ADR-004-postgres-system-of-record.md
│   ├── ADR-005-hybrid-retrieval-rerank.md
│   ├── ADR-006-peer-review-loop.md
│   ├── ADR-007-celery-async-ingestion.md
│   ├── ADR-008-grobid-pdf-parsing.md
│   ├── ADR-009-source-adapter-pattern.md
│   └── ADR-010-prompt-versioning.md
├── api/
│   └── openapi.yaml
├── diagrams/
│   ├── context.md
│   ├── containers.md
│   ├── agent-graph.md
│   └── verification-loop.md          # [P3]
└── runbooks/
    ├── deployment.md
    ├── model-management.md
    ├── incident-response.md
    └── evaluation-process.md
```

---

## 3. backend/

```
backend/
├── pyproject.toml
├── poetry.lock
├── Dockerfile
├── Dockerfile.worker
├── alembic.ini
├── .env.example
│
├── alembic/
│   ├── env.py
│   └── versions/
│       ├── 0001_initial_schema.py
│       ├── 0002_notes_and_profiles.py
│       └── 0003_verification_trail.py        # [P3]
│
├── app/
│   ├── __init__.py
│   ├── main.py                       # FastAPI app factory, lifespan, router mount
│   │
│   ├── core/
│   │   ├── config.py                 # pydantic-settings, all env config
│   │   ├── logging.py                # structured JSON logging + correlation IDs
│   │   ├── security.py               # JWT, password hashing, tenant context
│   │   ├── exceptions.py             # domain exception hierarchy
│   │   ├── dependencies.py           # FastAPI DI providers
│   │   ├── constants.py
│   │   └── tracing.py                # Langfuse/OTel span helpers
│   │
│   ├── api/
│   │   ├── router.py                 # aggregate v1 router
│   │   ├── middleware/
│   │   │   ├── auth.py
│   │   │   ├── rate_limit.py
│   │   │   ├── correlation.py
│   │   │   └── error_handler.py
│   │   └── v1/
│   │       ├── spaces.py             # CRUD research spaces
│   │       ├── search.py             # discovery endpoints
│   │       ├── papers.py             # pin/unpin, upload, status, full text
│   │       ├── chat.py               # turn submission + WS/SSE streaming
│   │       ├── notes.py
│   │       ├── compare.py            # comparison & gap analysis
│   │       ├── verification.py       # verification trail retrieval   [P3]
│   │       ├── admin.py              # model config, source health
│   │       └── health.py
│   │
│   ├── schemas/                      # pydantic request/response DTOs
│   │   ├── space.py
│   │   ├── paper.py
│   │   ├── search.py
│   │   ├── chat.py
│   │   ├── note.py
│   │   ├── comparison.py
│   │   ├── citation.py
│   │   ├── verification.py           # ReviewVerdict, ClaimFinding, LoopTrace  [P3]
│   │   └── common.py
│   │
│   ├── models/                       # SQLAlchemy ORM
│   │   ├── base.py
│   │   ├── user.py
│   │   ├── research_space.py
│   │   ├── paper.py
│   │   ├── chunk.py
│   │   ├── pin.py                    # space ↔ paper association
│   │   ├── turn.py
│   │   ├── citation.py
│   │   ├── note.py
│   │   ├── paper_profile.py
│   │   ├── comparison_report.py
│   │   ├── space_memory.py
│   │   └── verification_iteration.py # [P3] per-iteration audit row
│   │
│   ├── repositories/                 # data access, tenant-scoped
│   │   ├── base.py
│   │   ├── space_repo.py
│   │   ├── paper_repo.py
│   │   ├── chunk_repo.py
│   │   ├── turn_repo.py
│   │   ├── note_repo.py
│   │   ├── comparison_repo.py
│   │   └── verification_repo.py      # [P3]
│   │
│   ├── agents/
│   │   ├── base.py                   # Agent ABC: typed input/output, tracing, retries
│   │   ├── state.py                  # TurnState / graph state definitions
│   │   ├── supervisor.py             # routing agent
│   │   ├── query_planner.py
│   │   ├── discovery_agent.py
│   │   ├── ranking_agent.py          # semantic rank + cross-encoder rerank
│   │   ├── ingestion_agent.py
│   │   ├── retrieval_agent.py        # hybrid search + RRF + rerank + MMR
│   │   ├── answer_agent.py           # generator: draft + claim map
│   │   ├── peer_reviewer_agent.py    # [P3] independent claim-level critic
│   │   ├── refinement_controller.py  # [P3] accept/revise/re-retrieve/abstain
│   │   ├── notes_agent.py
│   │   └── memory_agent.py
│   │
│   ├── grounded/                     # evidence-grounded Compare (docs/compare-workflow.md)
│   │   ├── pdf_parsing.py            # page-aware text units, tables, captions, page rendering
│   │   ├── evidence.py               # versioned evidence builds + EmbeddingGemma index
│   │   ├── retrieval.py              # per-paper, per-task retrieval (ranking only)
│   │   ├── fact_types.py             # typed fact definitions and gap categories
│   │   ├── extraction.py             # narrow typed-fact extraction
│   │   ├── validation.py             # provenance / type / ownership / dimension checks
│   │   ├── normalizer.py             # shape-tolerant JSON normalizer, parse-status classes
│   │   ├── deterministic.py          # set, numeric, split, result and statistical comparisons
│   │   ├── numerics.py               # pandas/NumPy/SciPy calculations
│   │   ├── semantic.py               # source-limited interpretive comparison
│   │   ├── verifier.py               # per-finding verification + display policy
│   │   ├── gaps.py, novelty.py       # candidate gaps; corpus-based novelty candidates
│   │   ├── jobs.py, report.py        # background jobs; immutable report snapshot
│   │   └── evaluation.py             # plan §19 metrics and release gate
│   │
│   ├── graphs/                       # LangGraph wiring
│   │   ├── __init__.py
│   │   ├── main_graph.py             # supervisor graph
│   │   ├── discovery_graph.py
│   │   ├── qa_graph.py               # retrieve → generate → review → refine  [P3]
│   │   ├── compare_graph.py
│   │   ├── nodes.py                  # node function wrappers
│   │   ├── edges.py                  # conditional routing predicates
│   │   └── checkpointer.py           # Postgres checkpoint store
│   │
│   ├── verification/                 # [P3] the accuracy loop subsystem
│   │   ├── __init__.py
│   │   ├── loop.py                   # loop driver: iteration budget, wall-clock cap
│   │   ├── claim_extractor.py        # split answer into atomic verifiable claims
│   │   ├── entailment_checker.py     # claim ↔ evidence entailment judgement
│   │   ├── citation_validator.py     # verify cited chunk actually supports claim
│   │   ├── verdict_parser.py         # strict JSON verdict contract parsing
│   │   ├── scoring.py                # groundedness/confidence scoring
│   │   ├── convergence.py            # oscillation detection, early stop
│   │   ├── policies.py               # LC-1..LC-12 loop control rules
│   │   └── trail.py                  # persist + render verification trail
│   │
│   ├── retrieval/
│   │   ├── hybrid_retriever.py
│   │   ├── dense_search.py           # Qdrant ANN
│   │   ├── sparse_search.py          # BM25 / Postgres FTS
│   │   ├── fusion.py                 # reciprocal rank fusion
│   │   ├── reranker.py               # cross-encoder
│   │   ├── mmr.py                    # diversity selection
│   │   ├── query_rewriter.py         # context-aware rewrite + decomposition
│   │   └── context_builder.py        # token-budget packing with provenance
│   │
│   ├── ingestion/
│   │   ├── fetcher.py                # OA full-text resolution (Unpaywall, arXiv, PMC)
│   │   ├── pdf_parser.py             # GROBID client
│   │   ├── ocr.py                    # Tesseract fallback
│   │   ├── chunker.py                # section-aware semantic chunking
│   │   ├── embedder.py               # Ollama embeddings, batched + cached
│   │   ├── metadata_extractor.py
│   │   └── pipeline.py               # orchestrated ingest stages + status
│   │
│   ├── sources/                      # scholarly source adapters
│   │   ├── base.py                   # SourceAdapter interface
│   │   ├── arxiv.py
│   │   ├── semantic_scholar.py
│   │   ├── openalex.py
│   │   ├── core.py
│   │   ├── pubmed.py
│   │   ├── crossref.py
│   │   ├── unpaywall.py
│   │   ├── web_search.py             # supplementary knowledge base
│   │   ├── normalizer.py             # → canonical Paper model
│   │   ├── deduplicator.py           # DOI/arXiv/PMID/fuzzy-title merge
│   │   └── registry.py               # adapter registry + circuit breakers
│   │
│   ├── llm/
│   │   ├── provider.py               # LLMProvider interface (no cloud impls)
│   │   ├── ollama_client.py          # chat, embed, stream, keep-alive
│   │   ├── model_router.py           # model tiering: small/medium/large/verify
│   │   ├── token_counter.py
│   │   ├── streaming.py
│   │   └── guardrails.py             # untrusted-content delimiting, injection defence
│   │
│   ├── prompts/                      # externalised, versioned
│   │   ├── loader.py                 # jinja2 template loading + version pinning
│   │   ├── registry.yaml             # prompt → active version mapping
│   │   └── templates/
│   │       ├── supervisor/v1.jinja
│   │       ├── query_planner/v1.jinja
│   │       ├── answer_agent/v1.jinja
│   │       ├── peer_reviewer/v1.jinja        # [P3]
│   │       ├── refinement_regenerate/v1.jinja# [P3]
│   │       ├── claim_extractor/v1.jinja      # [P3]
│   │       ├── grounded/*.jinja              # extraction, validation, semantic, verify, gaps, novelty, vision
│   │       ├── notes_agent/v1.jinja
│   │       └── memory_summarizer/v1.jinja
│   │
│   ├── memory/
│   │   ├── conversation_memory.py    # recent verbatim window
│   │   ├── summarizer.py             # rolling summarisation
│   │   ├── findings_store.py         # accumulated conclusions/open questions
│   │   └── recall.py                 # vector recall of earlier turns
│   │
│   ├── services/                     # application services (use cases)
│   │   ├── space_service.py
│   │   ├── search_service.py
│   │   ├── paper_service.py
│   │   ├── chat_service.py
│   │   ├── chat_session_service.py   # chat sessions, mentions, compression
│   │   ├── note_service.py
│   │   ├── comparison_service.py
│   │   ├── export_service.py
│   │   └── health_service.py
│   │
│   ├── vectorstore/
│   │   ├── client.py                 # Qdrant client wrapper
│   │   ├── collections.py            # per-space collection lifecycle
│   │   ├── indexer.py
│   │   └── interface.py              # VectorStore ABC (pgvector swap-in)
│   │
│   ├── cache/
│   │   ├── redis_client.py
│   │   ├── search_cache.py
│   │   ├── embedding_cache.py
│   │   └── answer_cache.py
│   │
│   ├── workers/
│   │   ├── celery_app.py
│   │   ├── tasks/
│   │   │   ├── ingest_paper.py
│   │   │   ├── embed_chunks.py
│   │   │   ├── build_profile.py
│   │   │   ├── run_comparison.py
│   │   │   ├── summarize_memory.py
│   │   │   └── reindex_space.py
│   │   └── schedules.py
│   │
│   └── utils/
│       ├── text.py                   # normalisation, dedupe helpers
│       ├── identifiers.py            # DOI/arXiv/PMID parsing + validation
│       ├── pagination.py
│       ├── retry.py                  # backoff decorators
│       ├── circuit_breaker.py
│       └── timing.py
│
└── tests/
    ├── conftest.py
    ├── unit/
    │   ├── agents/
    │   │   ├── test_answer_agent.py
    │   │   ├── test_peer_reviewer_agent.py       # [P3]
    │   │   ├── test_refinement_controller.py     # [P3]
    │   │   ├── test_discovery_agent.py
    │   │   └── test_ranking_agent.py
    │   ├── verification/                         # [P3]
    │   │   ├── test_loop.py                      # budget, wall-clock, exhaustion
    │   │   ├── test_claim_extractor.py
    │   │   ├── test_entailment_checker.py
    │   │   ├── test_citation_validator.py
    │   │   ├── test_convergence.py               # oscillation / early stop
    │   │   └── test_policies.py
    │   ├── retrieval/
    │   │   ├── test_hybrid_retriever.py
    │   │   ├── test_fusion.py
    │   │   ├── test_reranker.py
    │   │   └── test_query_rewriter.py
    │   ├── sources/
    │   │   ├── test_normalizer.py
    │   │   ├── test_deduplicator.py
    │   │   └── test_adapters.py
    │   └── ingestion/
    │       ├── test_chunker.py
    │       └── test_profile_extractor.py
    ├── integration/
    │   ├── test_qa_graph.py                      # end-to-end loop behaviour [P3]
    │   ├── test_discovery_flow.py
    │   ├── test_ingestion_pipeline.py
    │   ├── test_compare_flow.py
    │   └── test_api_contracts.py
    ├── fixtures/
    │   ├── papers/                               # sample PDFs + parsed output
    │   ├── evidence_sets/
    │   └── reviewer_verdicts/                    # [P3] golden verdict JSON
    └── load/
        └── locustfile.py
```

---

## 4. frontend/

```
frontend/
├── package.json
├── tsconfig.json
├── next.config.js
├── tailwind.config.ts
├── Dockerfile
│
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                      # space list / dashboard
│   │   └── spaces/[spaceId]/
│   │       ├── page.tsx                  # chat view
│   │       ├── library/page.tsx          # pinned papers
│   │       ├── compare/page.tsx          # comparison matrix + gaps
│   │       └── notes/page.tsx
│   │
│   ├── components/
│   │   ├── chat/
│   │   │   ├── ChatWindow.tsx
│   │   │   ├── MessageBubble.tsx
│   │   │   ├── StreamingAnswer.tsx
│   │   │   ├── CitationChip.tsx
│   │   │   ├── ConfidenceBadge.tsx            # [P3]
│   │   │   └── VerificationTrail.tsx          # [P3] iteration-by-iteration audit
│   │   ├── search/
│   │   │   ├── SearchBar.tsx
│   │   │   ├── ResultCard.tsx
│   │   │   ├── RankingScore.tsx
│   │   │   ├── SourceFilters.tsx
│   │   │   └── SourceHealthBadge.tsx
│   │   ├── library/
│   │   │   ├── PaperList.tsx
│   │   │   ├── PinToggle.tsx
│   │   │   ├── UploadDropzone.tsx
│   │   │   └── IngestStatus.tsx
│   │   ├── compare/
│   │   │   ├── ComparisonMatrix.tsx
│   │   │   ├── CommonalitiesPanel.tsx
│   │   │   ├── ContradictionsPanel.tsx
│   │   │   └── GapsPanel.tsx
│   │   ├── notes/
│   │   │   ├── NoteEditor.tsx
│   │   │   └── AutoNoteCard.tsx
│   │   ├── reader/
│   │   │   ├── PdfViewer.tsx
│   │   │   └── PassageHighlighter.tsx
│   │   └── common/
│   │       ├── ProgressIndicator.tsx
│   │       ├── ErrorBoundary.tsx
│   │       └── EmptyState.tsx
│   │
│   ├── hooks/
│   │   ├── useChatStream.ts
│   │   ├── useSpace.ts
│   │   ├── usePapers.ts
│   │   ├── useSearch.ts
│   │   └── useVerification.ts                 # [P3]
│   │
│   ├── lib/
│   │   ├── api-client.ts
│   │   ├── websocket.ts
│   │   ├── types.ts
│   │   └── format.ts
│   │
│   └── store/
│       ├── spaceStore.ts
│       ├── chatStore.ts
│       └── libraryStore.ts
│
└── tests/
    ├── unit/
    └── e2e/
```

---

## 5. evaluation/

```
evaluation/
├── README.md
├── datasets/
│   ├── gold_questions.jsonl          # question, reference answer, reference passages
│   ├── unanswerable_probes.jsonl     # abstention tests
│   ├── ranking_labels.jsonl          # topic → relevance-graded papers
│   └── corpus/                       # fixed paper set for reproducibility
├── harness/
│   ├── runner.py
│   ├── metrics/
│   │   ├── retrieval_metrics.py      # recall@k, nDCG, MRR
│   │   ├── groundedness.py
│   │   ├── citation_precision.py
│   │   ├── answer_correctness.py     # LLM-judge + exact/semantic match
│   │   ├── abstention.py
│   │   └── loop_metrics.py           # [P3] iterations, approval rates, exhaustion
│   ├── judges/
│   │   └── local_judge.py            # local judge model, no cloud
│   └── reporters/
│       ├── console.py
│       ├── markdown.py
│       └── langfuse_export.py
├── experiments/
│   ├── prompt_ab/
│   ├── retrieval_configs/
│   └── loop_thresholds/              # [P3] tune acceptance score & budget
└── results/                          # gitignored run outputs
```

---

## 6. infra/

```
infra/
├── docker/
│   ├── ollama/
│   │   ├── Dockerfile
│   │   ├── entrypoint.sh             # pull + warm models on boot
│   │   └── models.txt                # chat, embed, rerank, verify models
│   ├── grobid/
│   │   └── docker-compose.fragment.yml
│   └── postgres/
│       └── init.sql
│
├── k8s/
│   ├── base/
│   │   ├── namespace.yaml
│   │   ├── api-deployment.yaml
│   │   ├── orchestrator-deployment.yaml
│   │   ├── worker-deployment.yaml
│   │   ├── frontend-deployment.yaml
│   │   ├── grobid-deployment.yaml
│   │   ├── ollama-statefulset.yaml   # GPU node affinity
│   │   ├── postgres-statefulset.yaml
│   │   ├── qdrant-statefulset.yaml
│   │   ├── redis-deployment.yaml
│   │   ├── minio-statefulset.yaml
│   │   ├── services.yaml
│   │   ├── ingress.yaml
│   │   ├── configmaps.yaml
│   │   ├── secrets.example.yaml
│   │   ├── hpa.yaml                  # api/orchestrator/worker autoscaling
│   │   └── network-policy.yaml       # egress allow-list enforcement
│   └── overlays/
│       ├── dev/
│       ├── staging/
│       └── prod/
│
├── terraform/                        # optional cloud/on-prem provisioning
│   ├── main.tf
│   ├── gpu_nodes.tf
│   └── variables.tf
│
└── monitoring/
    ├── prometheus/
    │   ├── prometheus.yml
    │   └── alerts.yml                # latency, loop-exhaustion, GPU saturation
    ├── grafana/
    │   └── dashboards/
    │       ├── latency.json
    │       ├── accuracy.json         # [P3] approval rates, iterations, groundedness
    │       └── infrastructure.json
    └── langfuse/
        └── docker-compose.fragment.yml
```

---

## 7. scripts/ & data/

```
scripts/
├── bootstrap.sh                      # first-run setup
├── pull_models.sh                    # ollama model provisioning
├── seed_demo_space.py
├── reindex_all.py
├── run_evaluation.sh
├── export_space.py
└── egress_audit.py                   # verify no disallowed outbound traffic

data/                                 # gitignored
├── pdfs/
├── parsed/
├── qdrant/
├── postgres/
└── ollama/
```

---

## 8. Module Ownership Map (Phase 3 accuracy loop)

| Concern | Primary modules |
|---|---|
| Loop driver & budget | `app/verification/loop.py`, `app/verification/policies.py` |
| Independent review | `app/agents/peer_reviewer_agent.py`, `prompts/templates/peer_reviewer/` |
| Routing after review | `app/agents/refinement_controller.py`, `app/graphs/qa_graph.py` |
| Claim-level checks | `verification/claim_extractor.py`, `entailment_checker.py`, `citation_validator.py` |
| Scoring & confidence | `verification/scoring.py` |
| Stop conditions | `verification/convergence.py` |
| Audit persistence | `models/verification_iteration.py`, `repositories/verification_repo.py`, `verification/trail.py` |
| API exposure | `api/v1/verification.py`, `schemas/verification.py` |
| UI | `components/chat/VerificationTrail.tsx`, `ConfidenceBadge.tsx` |
| Measurement | `evaluation/harness/metrics/loop_metrics.py`, `experiments/loop_thresholds/` |
