# R.Space — release tracker

Updated 2026-12-21. **Plan: ship a presentable desktop app to testers first. Everything else waits for their feedback.**
Status: `[ ]` open · `[~]` in progress · `[x]` done · `[-]` dropped (say why)

## Architecture track (active, one item at a time, each with contract tests)

- [~] **S1. Search index behind one interface** (vector + keyword).
  - [x] 1a. `SearchIndex` interface + `InMemorySearchIndex` (unchanged behaviour); all 8 call sites switched;
    `spaces/service.py` no longer touches private `_data`; `ingest_store` kept as a thin compatibility facade.
    12 contract tests in `tests/unit/platform/retrieval/test_search_index_contract.py`. Suite: 275 pass.
  - [x] Bug found by the contract tests: keyword search scored a term 0 when it appeared in every chunk
    (e.g. a one-chunk space returned no keyword hits). Fixed with BM25-style smoothed IDF.
    **Run the QASPER harness on the Mac to confirm retrieval quality did not drop.**
  - [ ] 1b. Persistent SQLite implementation (FTS5 keyword search + stored float32 vectors, loaded lazily per space;
    no full rebuild at startup). Must pass the same contract tests plus a restart test.
  - [ ] 1c. Make the implementation a setting; later pgvector for the server profile.
- [ ] S2. Background jobs (durable, restart-safe).
- [ ] S3. In-memory state (rate limits, review trail, job registry).
- [ ] S4. Database: Postgres support.
- [ ] S5. Model gateway.
- [ ] S6. File storage interface.
- [ ] S7. Two API processes end-to-end check.

## Milestone 1 — Desktop v0.1 for testers (the only active milestone)

Target: macOS Apple Silicon first (the dev machine), Windows second. Requirements for a tester:
the R.Space installer + Ollama. No Python, Node, terminal or database steps.

### D0. Repo hygiene
- [x] R1 dependencies pinned. Frontend: `npm test` 134/134, `tsc` clean. Backend on Python 3.13: 260 pass;
  the 3 launcher failures were from an incomplete test copy, not the code.
- [ ] Fix flaky `test_deleting_space_stops_its_running_job` (passes about 2 runs in 3; timing race).
- [ ] R2 line endings (`.gitattributes` + renormalise, one commit).
- [ ] R3 LICENSE.
- [ ] R5 one `.env.example`.

### D1. App-data paths
- [ ] Database, uploads, setup files and logs live in the OS app-data folder
  (macOS `~/Library/Application Support/R.Space`, Windows `%APPDATA%\R.Space`), not `./data`.

### D2. Safe automatic migration (desktop profile only)
- [ ] On startup: back up SQLite, run Alembic upgrade, refuse to start only if the upgrade fails.

### D3. Single-user desktop mode
- [ ] First run creates the local owner automatically; no setup token or admin screens.
  Multi-account stays available for the later lab-server profile.

### D4. First-run setup screen
- [ ] Detect Ollama (link to installer if missing), RAM/GPU/disk → choose weak/student/deep tier (U1).
- [ ] Download the tier's models with progress; show total size first.
- [ ] Chat time limit and timeouts follow the tier (CPU laptops must not abstain constantly).

### D5. Frontend as static files
- [ ] `output: 'export'`; replace dynamic route `spaces/[id]` with `/space?id=`.
- [ ] API base URL injected at runtime (no fixed 8321).

### D6. Backend as one executable
- [ ] PyInstaller build of FastAPI (sidecar); free port chosen at launch; single worker.

### D7. Desktop shell
- [ ] Tauri app: starts backend, waits for health, opens window, stops backend on quit.
- [ ] `.dmg` for macOS; `.msi`/`.exe` for Windows after macOS works.

### D8. Presentable
- [ ] Sample space on first run (2-3 open-access papers) so the app is never empty.
- [ ] Friendly states: Ollama stopped, model missing, no internet for search.
- [ ] README with real screenshots; short "how to test" guide.

### D9. Tester release
- [ ] GitHub Release, unsigned beta with Gatekeeper/SmartScreen instructions (signing later).
- [ ] Feedback link in the app + 10-minute test script; 5-10 testers.

## Deferred until tester feedback (not deleted, just not now)
Items below keep their original detail. Re-prioritise after Milestone 1.

## P0 — Release blockers (repo hygiene)

- [~] **R1. Pin dependencies.**
  Frontend: every package was `"latest"`. Backend: open-ended `>=` ranges.
  - [x] Frontend `package.json` + lock root pinned to exact installed versions; `engines.node` 22. (`npm test` 134/134, `tsc` clean)
  - [x] Backend `pyproject.toml` bounded to installed versions, `<next major>` (`<next minor>` for 0.x).
  - [ ] Run `make test` on the Mac to confirm the backend still installs and passes.
  - [ ] Optional: generate a full lock (`uv pip compile` or `pip freeze > backend/requirements.lock.txt`).
  - Done when: a fresh clone installs with `npm ci` and `pip install -e ".[test]"` and both test suites pass.

- [ ] **R2. Normalise line endings.** 232 files show as modified purely from CRLF/LF churn.
  Add `* text=auto eol=lf` (+ `*.ps1 text eol=crlf`, keep `*.pdf binary`) to `.gitattributes`, then
  `git add --renormalize .` and commit on its own.
  - Done when: `git status` is clean after checkout on macOS and Windows.

- [ ] **R3. Add a LICENSE.** Choose MIT / Apache-2.0 (permissive) or AGPL-3.0 (keeps hosted forks open).
  - Done when: `LICENSE` exists and README states it.

- [ ] **R4. Fix or remove `docker-compose.yml`.** Uses port 8000 (app is 8321) and `.env.example`, and declares
  Postgres/MinIO/Redis/Qdrant/GROBID that the app does not use; Postgres would break first-admin setup
  (`setup_token_file()` requires SQLite). Also `Dockerfile` installs editable before copying source.
  - Done when: compose either starts a working app + Ollama only, or is deleted and README says "no Docker in v0.1".

- [ ] **R5. One source of truth for configuration.** Root `.env.example` and `backend/.env.example` disagree
  (app name, models); README admits the defaults are stale. Make `backend/.env.example` canonical, list
  the models actually used, and delete or redirect the root file.

## P1 — Will hurt first users

- [ ] **U1. Hardware tier detection at first run.** Chat cap is 20 s wall clock for up to 3 answer+review
  rounds with a 15 s Ollama timeout; CPU laptops will abstain constantly. Detect RAM/VRAM/disk
  (reuse the local-LLM guardrail project), pick weak/student/deep tier, and show what was chosen.
  Also make the chat time limit tier-dependent.
- [ ] **U2. Install guide for a clean machine** (macOS + Windows + Linux): Python 3.13, Node 22, Ollama, model
  pull list with total size (~20 GB), `migrate`, first-admin setup. Test it end to end on a machine that has never run R.Space.
- [ ] **U3. Cross-platform launcher check.** Upload dir, launcher and docs are Windows-centric
  (LOCALAPPDATA, PowerShell, Job Objects). Verify `python app.py` on macOS.
- [ ] **U4. Restart safety for background work.** Compare marks jobs INTERRUPTED (good). Verify ingestion and
  memory-update tasks (`asyncio.create_task`) cannot leave papers stuck "ingesting" after a restart; add
  a startup sweep if they can.
- [ ] **U5. OCR for scanned PDFs in Library.** Reuse the Qwen3-VL OCR prompt already used by Compare instead of
  leaving uploads `DEGRADED`.

## P1 — Architecture

- [ ] **A1. Persistent retrieval index.** `QdrantVectorStore` is in-memory (only health-checks Qdrant); all
  embeddings are JSON in SQLite and reloaded at startup; sparse search re-tokenises every chunk per
  question. Move to sqlite-vec + SQLite FTS5 (still local, one file), or document size limits for v0.1.
- [ ] **A2. Document "single process only".** Chunks, rate limits, compare jobs and verification trail
  live in process dicts; >1 uvicorn worker breaks them. Enforce `workers=1` in the launcher and say so.
- [ ] **A3. Data-class LLM router (prerequisite for any cloud API).**
  - Add provenance to `Paper` (`discovered` vs `uploaded`) + migration.
  - Classes: **P** public paper content → API allowed · **U** user-derived (questions, rewrites, memory,
    notes, gaps, novelty, writing) → local unless the space opts in · **X** uploads → local unless user marks public.
  - Route every LLM call through one router (today `get_ollama_client()` is called directly in chat,
    compare, papers, notes). Keep embeddings local; store the embedding model on each chunk row.
  - Log provider/model/version per call; local pinned models stay the reference for published results.
- [ ] **A4. Honest privacy statement.** Discovery queries already leave the device (arXiv, OpenAlex,
  Crossref, Semantic Scholar, PubMed, DuckDuckGo). README: "private by default; here is exactly what leaves the device".
- [ ] **A5. LLM call telemetry.** Per-call latency, model, tokens (and cost once APIs exist).

## P2 — Code quality & research credibility

- [ ] **Q1. Remove paper-specific heading rules.** `_canonical_heading` contains phrases from the word2vec paper
  ("continuous skip-gram", "new log-linear model", "parallel training"…). Generalise or use GROBID
  (already configured). Re-run the chunking benchmark after the change.
- [ ] **Q2. Apply `delimit_untrusted()` to all evidence prompts** (only the notes agent uses it today).
- [ ] **Q3. Better token estimate.** `estimate_tokens` = word count, which undercounts ~1.3× vs an 8K context.
- [ ] **Q4. Remove runtime test wiring.** `QAOrchestrator.answer` reassigns `SessionLocal` in three modules per call → dependency injection.
- [ ] **Q5. SSRF validator.** `socket.getaddrinfo` blocks the event loop and httpx re-resolves (DNS rebinding).
  Resolve once off-thread and connect to the validated IP (or pin with a custom transport).

## Later (v0.2+)
- Writing module (local LLM by default, U-class).
- Optional cloud provider for P-class tasks after A3 + A4.
- Hosted / multi-machine deployment (Postgres, real vector DB, job queue).
- Research: local vs API quality on P-class tasks only, as an evaluation contribution.

- Scalable architecture (review 2026-12-21): model gateway, storage/queue interfaces,
  pgvector + workers, shared public-paper corpus, lab-server Compose, Kubernetes/Helm.
- Evaluation upgrade (research track, can run in parallel): MiniCheck/HHEM faithfulness,
  human-labelled gold subset, two frontier judges on public benchmark data only.
