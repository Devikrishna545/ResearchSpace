<p align="center">
  <img src="frontend/public/brand/tile-192.png" alt="R.Space logo" width="96">
</p>

<h1 align="center">R.Space</h1>

<p align="center">
  <b>A private, local-first AI research workspace with citation-verified answers.</b><br>
  Find papers, pin them into research spaces, ask questions, compare papers and take notes,
  with every AI answer checked against the exact passage it cites.
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="Python 3.13" src="https://img.shields.io/badge/python-3.13-3776AB">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-black">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.141-009688">
  <img alt="Local LLMs via Ollama" src="https://img.shields.io/badge/LLM-Ollama%20(local)-555">
  <img alt="Status: v0.1 prototype" src="https://img.shields.io/badge/status-v0.1%20prototype-orange">
</p>

---

## Contents

1. [Why R.Space](#why-rspace)
2. [Features](#features)
3. [Architecture](#architecture)
4. [How the core flows work](#how-the-core-flows-work)
5. [Modules](#modules)
6. [Project structure](#project-structure)
7. [Data model](#data-model)
8. [Getting started](#getting-started)
9. [Configuration](#configuration)
10. [Testing](#testing)
11. [Research and evaluation](#research-and-evaluation)
12. [Open points and roadmap](#open-points-and-roadmap)
13. [Documentation](#documentation)
14. [License and contact](#license-and-contact)

---

## Why R.Space

Researchers use AI to read papers, but two problems remain:

- **Answers are hard to trust.** Chat tools can state things a paper never says, or cite the wrong source.
- **Research ideas are sensitive.** Questions, notes and gap analyses reveal unpublished work, yet most tools send them to a cloud service.

R.Space answers from your pinned papers only, has a second model **review every claim against its cited passage**, and **declines** when the evidence is missing. All AI runs locally through [Ollama](https://ollama.com); papers, notes, questions and memory stay on your machine.

## Features

| Module | What it does |
|---|---|
| **Discover** | One search across arXiv, OpenAlex, Crossref, PubMed, Semantic Scholar and CORE, with de-duplication, ranking, domain tags (`#ml`, `#nlp`, `#medical`, `#physics`) and optional web search. |
| **Library** | Pin papers to a space; full-text or abstract ingestion with page-aware chunking; upload your own PDFs (up to 30 MiB); filter and sort. |
| **Chat** | Answers as up to five short claims, each tied to exact chunk IDs, page and section; peer-review verification loop; export as Markdown or JSON. |
| **Compare** | Background, evidence-grounded comparison of 2+ papers: typed facts, numbers computed in Python, verified findings, candidate research gaps, optional novelty check. |
| **Notes** | Paper reader with highlights and anchored notes, AI-suggested notes; notes also inform chat answers; share a note or finding. |
| **Space memory** | A running summary of findings, open questions and recent work per space, visible from every module. |
| **Accounts** | Local Argon2id accounts, revocable HttpOnly cookie sessions, CSRF/origin checks, per-user ownership of every resource. |

## Architecture

R.Space is a **modular monolith**: one FastAPI backend split into feature modules, a shared platform layer, and a Next.js frontend. Everything that holds research content stays inside one trust boundary.

```mermaid
flowchart LR
    subgraph Device["Your computer (trust boundary)"]
        direction TB
        UI["Next.js frontend<br/>Discover · Library · Chat · Compare · Notes · Memory"]
        subgraph API["FastAPI backend"]
            direction TB
            MOD["Feature modules<br/>auth · spaces · papers · discovery<br/>chat · compare · notes · sharing"]
            PLAT["Platform layer<br/>LLM client · retrieval · verification<br/>HTTP client · cache · observability"]
            MOD --> PLAT
        end
        DB[("SQLite<br/>papers, chunks, chats,<br/>citations, notes, memory, jobs")]
        FILES[("Private PDF store<br/>owner-only uploads")]
        LLM["Ollama<br/>chat, review, vision, embeddings"]
        UI -- "REST + cookie session" --> API
        PLAT --> DB
        PLAT --> FILES
        PLAT --> LLM
    end
    SRC["Public scholarly sources<br/>arXiv · OpenAlex · Crossref · PubMed<br/>Semantic Scholar · CORE · web search"]
    PLAT -- "search queries and open-access PDFs only" --> SRC
```

**Design principles**

- **Local by default.** Only search queries and open-access PDF downloads leave the device.
- **Evidence first.** Every claim must cite retrieved chunk IDs; unsupported claims never get a verified badge.
- **Paper text is data, not instructions.** Evidence is passed to models as untrusted input.
- **Reproducible.** Model tags are pinned and their digests are recorded with Compare results.
- **Fail closed.** The API refuses to start on an unmigrated database; ownership checks return 404 rather than leaking existence.

| Layer | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS, Zustand, react-markdown |
| Backend | FastAPI, Pydantic v2, SQLAlchemy (async), aiosqlite, Alembic |
| AI | Ollama: Llama 3.2 / Gemma 3 (chat and review), Qwen3 and Qwen3-VL (Compare), nomic-embed-text and EmbeddingGemma (embeddings) |
| PDF | pypdf, pdfplumber, pypdfium2 |
| Retrieval | `SearchIndex` interface: dense cosine search + BM25-style keyword search, RRF fusion, reranking, MMR, context budgeting |
| Security | Argon2id, HttpOnly sessions, CSRF, SSRF-guarded fetching, Fernet-encrypted third-party tokens |
| Tests | pytest + pytest-asyncio (backend), Node test runner, `tsc`, ESLint, Next build (frontend) |

## How the core flows work

### 1. Discover and pin a paper

```mermaid
flowchart LR
    Q["Search query<br/>+ domain tags"] --> PLAN["Query planner<br/>picks sources and categories"]
    PLAN --> FAN{{"Parallel source adapters"}}
    FAN --> A1[arXiv] & A2[OpenAlex] & A3[Crossref] & A4[PubMed] & A5[Semantic Scholar] & A6[CORE] & A7[Web search]
    A1 & A2 & A3 & A4 & A5 & A6 & A7 --> NORM["Normalise<br/>(owner-scoped 15-min cache)"]
    NORM --> DEDUP["De-duplicate<br/>DOI · arXiv ID · title"]
    DEDUP --> RANK["Rank"] --> RES["Results"]
    RES -- "Pin" --> ING["Ingestion<br/>(see below)"]
```

### 2. Ingest a paper

```mermaid
flowchart LR
    PIN["Pinned paper<br/>or uploaded PDF"] --> FETCH{"Open-access PDF?"}
    FETCH -- "yes (HTTPS, public IP,<br/>size and type checked)" --> PARSE["Extract text per page"]
    FETCH -- "no" --> ABS{"Abstract available?"}
    ABS -- "yes" --> DEG1["Abstract only<br/>status DEGRADED"]
    ABS -- "no" --> DEG2["No text<br/>status DEGRADED"]
    PARSE --> CHUNK["Heading-aware chunking<br/>350 words, 50 overlap,<br/>never crosses page or section"]
    DEG1 --> CHUNK
    CHUNK --> EMB["Embed locally<br/>(Ollama)"]
    EMB --> STORE[("Chunk rows<br/>+ SearchIndex")]
    STORE --> READY["Status READY"]
```

### 3. Ask a question: the verification loop

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant O as QA orchestrator
    participant R as Hybrid retriever
    participant A as Answer agent
    participant V as Peer reviewer
    participant C as Controller
    participant D as Database

    U->>O: Question in a research space
    O->>O: Rewrite follow-ups into a standalone query
    O->>R: Retrieve
    R-->>O: Evidence set (dense + keyword, fused, reranked, MMR, budgeted)
    loop up to 3 iterations within the time cap
        O->>A: Question + evidence
        A-->>O: Up to 5 claims, each with exact chunk IDs
        O->>V: Claims + the same evidence
        V-->>O: Verdict per claim, score, feedback
        O->>C: Check citations, coverage, grounding similarity
        C-->>O: Accept, revise, re-retrieve or abstain
    end
    O->>D: Save turn, citations and full review trail
    O-->>U: Verified answer, best-effort answer with warning, or abstention
```

### 4. Compare papers (background job)

```mermaid
flowchart TB
    START["Select 2+ pinned papers"] --> J["Job queued<br/>(one local model slot)"]
    J --> P1["parsing<br/>text, tables, figures; vision OCR for up to 12 pages"]
    P1 --> P2["indexing<br/>evidence build with pinned embedding model"]
    P2 --> P3["extracting_facts<br/>typed facts per paper (reused when unchanged)"]
    P3 --> P4["validating_facts<br/>provenance, type, ownership, dimension"]
    P4 --> P5["comparing<br/>deterministic comparison of validated facts"]
    P5 --> P6["computing_numerics<br/>numbers, splits and statistics in Python"]
    P6 --> P7["verifying_findings<br/>interpretive findings vs source spans"]
    P7 --> P8["identifying_candidate_gaps"]
    P8 --> P9["checking_novelty_optional<br/>needs 20+ corpus items"]
    P9 --> P10["rendering_report<br/>page-linked report, models and digests recorded"]
```

A restart marks running jobs **Interrupted**; re-running reuses completed evidence builds and facts. Reports built on an older evidence build are flagged **stale**.

## Modules

### Backend feature modules (`backend/app/modules`)

| Module | Responsibility | Key files |
|---|---|---|
| `auth` | Accounts, first-admin setup, sessions, admin user management, OpenAlex consent | `api.py`, `orm/user.py`, `orm/auth_session.py` |
| `spaces` | Research spaces: create, archive, duplicate, delete, content search, memory | `service.py`, `orm/research_space.py`, `orm/pin.py`, `orm/space_memory.py` |
| `discovery` | Multi-source scholarly and web search | `service.py`, `query_planner.py`, `ranking.py`, `providers/*` (one adapter per source, `deduplicator.py`, `taxonomy.py`) |
| `papers` | Pinning, PDF fetch and upload, chunking, embedding, reader data | `service.py`, `ingestion/upload.py`, `orm/paper.py`, `orm/chunk.py` |
| `chat` | Q&A orchestration, chat sessions, memory agent, export | `service.py` (`QAOrchestrator`), `sessions.py`, `agents/answer_agent.py`, `agents/memory_agent.py`, `memory/*` |
| `compare` | Grounded comparison pipeline and reports | `grounded/jobs.py` (pipeline), `extraction.py`, `validation.py`, `numerics.py`, `semantic.py`, `verifier.py`, `gaps.py`, `novelty.py`, `report.py`, `tiers.py` |
| `notes` | Manual, anchored and AI-suggested notes; notes as chat evidence | `service.py`, `agent.py`, `repository.py` |
| `sharing` | Share notes and findings: edited copy, mailto, PNG, optional LinkedIn | `api.py`, `orm.py` |

### Platform layer (`backend/app/platform`)

| Package | Responsibility |
|---|---|
| `llm` | Ollama client (chat, streaming, embeddings, model digests), model tiers, JSON parsing of model output, Jinja prompt templates |
| `retrieval` | `SearchIndex` interface, hybrid retriever, query rewriter, RRF fusion, reranker, MMR, context builder |
| `verification` | Verification loop driver, policies, claim grounding, verdict parsing, review trail |
| `http` | Shared pooled HTTP client, SSRF guard, circuit breaker |
| `cache` | Owner-scoped source result cache |
| `observability` | Health checks |

### Core (`backend/app/core`)

`config.py` (settings), `auth.py` (password hashing, sessions, rate limits), `ownership.py` (per-request ownership checks), `upload_limit.py` (streaming upload size limit), `logging.py`, `exceptions.py`.

### Frontend features (`frontend/features`)

| Feature | Responsibility |
|---|---|
| `auth` | Sign-in, setup, settings dialogs, notifications |
| `spaces` | Dashboard, workspace shell, per-tab state persistence, space memory panel |
| `discovery` | Search box, filters, results, pinning |
| `papers` | Library, PDF upload, ingestion polling, reader highlights |
| `chat` | Chat sessions, pending-request recovery, citation mapping, export |
| `compare` | Compare runs, job polling, report rendering |
| `notes` | Notes list and editor |

Shared code lives in `frontend/lib` (API client, types, task events) and `frontend/components/ui`.

## Project structure

```text
ResearchSpace/
├── app.py                      # One-command launcher: FastAPI (8321) + Next.js (3000)
├── Makefile, make.ps1          # install · migrate · run · test · lint
├── RELEASE_TODO.md             # Release and architecture tracker
├── ToDos.txt                   # Product and UI backlog
├── backend/
│   ├── app/
│   │   ├── main.py             # App factory, lifespan, middleware
│   │   ├── api/v1/router.py    # Central API router (/v1)
│   │   ├── core/               # Settings, auth, ownership, limits
│   │   ├── db/                 # Engine, session, base, SQLite retry
│   │   ├── modules/            # Feature modules (see Modules)
│   │   ├── platform/           # LLM, retrieval, verification, HTTP, cache
│   │   └── shared/             # Identifiers, text helpers, common schemas
│   ├── alembic/versions/       # 9 schema migrations
│   ├── scripts/                # migrate, reset_setup_token, audits, evaluations
│   ├── evaluations/            # Ranking and compare evaluation reports
│   └── tests/                  # unit · api · integration · launcher
├── frontend/
│   ├── app/                    # Routes: / (dashboard), /spaces/[id]
│   ├── features/               # Feature folders (see Modules)
│   ├── components/ui/          # Shared UI components
│   ├── lib/                    # API client, types, utilities
│   └── tests/                  # Node UI-state tests
├── research/                   # Reproducible experiments (not imported by the app)
│   ├── chat_chunking/          # Chunking strategy benchmark
│   └── qasper_validation/      # QASPER + full-PDF validation
├── docs/                       # Requirements, architecture, HLD, LLD, plans, reference
└── issues/                     # Test reports
```

## Data model

Simplified; see [`docs/11-lld.md`](docs/11-lld.md) for every table and column.

```mermaid
erDiagram
    USER ||--o{ RESEARCH_SPACE : owns
    USER ||--o{ PAPER : owns
    USER ||--o{ AUTH_SESSION : has
    RESEARCH_SPACE ||--o{ PIN : contains
    PAPER ||--o{ PIN : "pinned via"
    PAPER ||--o{ CHUNK : "split into"
    RESEARCH_SPACE ||--o{ CHAT_SESSION : has
    CHAT_SESSION ||--o{ TURN : contains
    TURN ||--o{ CITATION : cites
    CHUNK ||--o{ CITATION : "cited by"
    RESEARCH_SPACE ||--o{ NOTE : has
    RESEARCH_SPACE ||--o| SPACE_MEMORY : summarises
    RESEARCH_SPACE ||--o{ ANALYSIS_JOB : runs
    RESEARCH_SPACE ||--o{ COMPARISON_REPORT : has
```

## Getting started

### Prerequisites

| Requirement | Version |
|---|---|
| Python | 3.13 |
| Node.js | 22 |
| Ollama | running on `http://localhost:11434` |
| Disk for models | about 20 GB for the student tier |

Pull the models:

```bash
ollama pull llama3.2:3b
ollama pull gemma3
ollama pull nomic-embed-text
# Compare (student tier)
ollama pull qwen3:8b
ollama pull qwen3-vl:8b-instruct
ollama pull embeddinggemma:300m-qat-q4_0
```

For a smaller machine, Compare also supports a weak tier (`qwen3:4b`, `qwen3-vl:4b-instruct`); see [`docs/plans/compare-workflow.md`](docs/plans/compare-workflow.md).

### Install and run

**macOS / Linux**

```bash
cd backend
python3.13 -m venv .venv
.venv/bin/python -m pip install -e ".[test]"
cp .env.example .env            # then edit as needed
.venv/bin/python -m scripts.migrate
cd ../frontend && npm ci && cd ..
python3 app.py
```

**Windows (PowerShell)**

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[test]"
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m scripts.migrate
cd ..\frontend; npm ci; cd ..
python app.py
```

Open <http://localhost:3000>. The API runs on <http://localhost:8321> (OpenAPI at `/openapi.json`). On first launch, create the administrator account with the one-time setup token printed by the backend.

> Migrations are explicit: `scripts.migrate` backs up the SQLite file before upgrading, and the API refuses to start on an outdated schema. Full details, recovery steps and optional LinkedIn setup are in the [operations reference](docs/05-operations-reference.md).

## Configuration

Settings are read from `backend/.env`. The most important ones:

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | SQLite database | `sqlite+aiosqlite:///./data/dev.db` |
| `OLLAMA_BASE_URL` | Ollama host | `http://localhost:11434` |
| `OLLAMA_MODEL_SMALL` / `MEDIUM` / `LARGE` / `VERIFY` | Rewriting / answering / heavy review / peer review | see `.env.example` |
| `OLLAMA_MODEL_EMBED` | Embedding model | `nomic-embed-text` |
| `GROUNDED_TIER` | Compare tier: `weak`, `student`, `deep` | `student` |
| `LOOP_MAX_ITERATIONS` | Verification iterations | `3` |
| `LOOP_WALL_CLOCK_CAP_MS` | Verification time cap | `20000` |
| `LOOP_ACCEPTANCE_THRESHOLD` | Reviewer score to accept | `0.90` |
| `SEMANTIC_SCHOLAR_API_KEY`, `CORE_API_KEY`, `PUBMED_API_KEY` | Optional source keys | unset |
| `WEB_SEARCH_PROVIDER` | `duckduckgo`, `brave`, `tavily`, `searxng` | `duckduckgo` |
| `UPLOAD_DIR` | Private PDF storage outside the repo | OS app-data folder |

Never commit `backend/.env`, databases or uploads; they are git-ignored. The complete list is in the [operations reference](docs/05-operations-reference.md#environment-variables-that-matter).

## Testing

| Suite | Command | Current result |
|---|---|---|
| Backend (unit, API, integration, launcher) | `cd backend && .venv/bin/python -m pytest -q` | 276 passed, 5 skipped |
| Search index contract tests | `pytest tests/unit/platform/retrieval/test_search_index_contract.py` | 12 passed |
| Frontend UI-state tests | `cd frontend && npm test` | 134 passed |
| Frontend type check, lint, build | `npm run typecheck && npm run lint && npm run build` | passing |

Every storage interface gets **contract tests** that each implementation (in-memory, SQLite, later pgvector) must pass, so backends can be swapped without changing behaviour.

## Research and evaluation

`research/` holds reproducible, opt-in experiments that never touch application data:

- **Chunking benchmark:** four chunking strategies on frozen local paper evidence, with retrieval and answer metrics.
- **QASPER + full-PDF validation:** 200 document-disjoint questions × 3 arms × 3 seeds, scored with the official QASPER evaluator (Answer F1, Evidence F1).
- **Ranking and compare evaluations:** in `backend/evaluations/`.

Planned improvements: a specialised claim-verification model (for example MiniCheck), a human-labelled gold subset with inter-annotator agreement, and independent frontier-model judges on public benchmark data only.

## Open points and roadmap

The live tracker is [`RELEASE_TODO.md`](RELEASE_TODO.md).

### Architecture track (in progress)

| # | Item | Status |
|---|---|---|
| S1 | Search index behind one interface; persistent SQLite version (FTS5 + stored vectors, no rebuild at startup) | Interface and contract tests done; persistent version next |
| S2 | Durable, restart-safe background jobs (ingestion, compare, memory) | Open |
| S3 | Move in-memory state (rate limits, review trail, job registry) to shared storage | Open |
| S4 | PostgreSQL support alongside SQLite | Open |
| S5 | Model gateway: one entry point, per-call logging, tier timeouts, data-class routing | Open |
| S6 | File storage interface (local folder, then S3 / Azure Blob) | Open |
| S7 | End-to-end check with two API processes | Open |

### Desktop v0.1 for testers

- [x] Dependencies pinned; MIT license
- [ ] Normalise line endings (`.gitattributes`); single `.env.example`
- [ ] App data in the OS app-data folder; automatic migration with backup
- [ ] Single-user desktop mode (no setup token)
- [ ] First-run screen: Ollama check, hardware tier detection, model download
- [ ] Static frontend export; packaged backend; Tauri app (`.dmg` first, then Windows)
- [ ] Sample space on first run; screenshots; tester guide

### Known limitations

- Small local models can be slow and may abstain when evidence is thin; time limits are not yet tier-aware.
- The vector index is held in memory and rebuilt at startup, so very large libraries start slowly (fixed by S1).
- Single process only: running more than one API worker is not supported yet (S2, S3).
- Section detection works best on numbered arXiv-style headings; scanned PDFs need OCR before upload.
- Discovery queries are sent to public scholarly APIs; everything else stays local.
- Internet-facing deployment needs HTTPS, secure cookies, shared rate limits and monitoring first.

### Future scope

```mermaid
flowchart LR
    B["v0.1 Beta<br/>desktop app for testers"] -->|tester feedback| D["v0.2 Desktop and lab<br/>installer, lab server, OCR"]
    D -->|institutional pilot| W["v0.3 Writing<br/>paper-writing module (local),<br/>Zotero/BibTeX, team spaces"]
    W -->|evaluation results| P["v1.0 Platform<br/>opt-in cloud AI for public papers,<br/>hosted edition, SSO, audit logs"]
```

## Documentation

| Document | Contents |
|---|---|
| [`docs/01-requirements.md`](docs/01-requirements.md) | Requirements |
| [`docs/02-architecture.md`](docs/02-architecture.md) | Architecture overview |
| [`docs/03-file-structure.md`](docs/03-file-structure.md) | Complete file layout |
| [`docs/04-system-design.md`](docs/04-system-design.md) | System design |
| [`docs/05-operations-reference.md`](docs/05-operations-reference.md) | Setup, migrations, configuration, privacy and sharing details |
| [`docs/10-hld.md`](docs/10-hld.md) / [`docs/11-lld.md`](docs/11-lld.md) | High- and low-level design |
| [`docs/plans/`](docs/plans) | Compare workflow and implementation plans |
| [`docs/diagrams/`](docs/diagrams) | Class diagram |

## License and contact

Released under the [MIT License](LICENSE).

Built by **Devi Krishna Unnikrishnan** · [GitHub](https://github.com/Devikrishna545) · [LinkedIn](https://linkedin.com/in/devi-krishna-u-89b708121) · devikrishna545@gmail.com
