# Compare Module – Current Workflow

This document describes how the Compare feature works on `main` today. It covers
the models used, what is analysed at each step, and the known gaps compared with
the target design in [comparetodos.txt](../comparetodos.txt).

## Models

All models run locally through Ollama. They are chosen by tier in
[model_router.py](../backend/app/llm/model_router.py).

| Tier | Model (`backend/.env`) | Default in `config.py` | Used in Compare for |
|---|---|---|---|
| MEDIUM | `llama3.2:3b` | `llama3.1:8b` | First try for the comparison and the gap analysis |
| LARGE | `gemma3:latest` | `llama3.1:8b` | Paper profile extraction; retry for comparison and gaps; the reviewer's 3rd round |
| VERIFY | `gemma3:latest` | `llama3.1:8b` | Reviewer, rounds 1–2 |
| EMBED | `nomic-embed-text` | `nomic-embed-text` | Not used by Compare |

### Time limits

| Setting | Value | Source |
|---|---|---|
| `OLLAMA_TIMEOUT_S` (each model call) | 120 s | `.env` |
| `LOOP_WALL_CLOCK_CAP_MS` (review loop) | 120 000 ms | `.env` |
| `LOOP_MAX_ITERATIONS` | 3 | default |
| `LOOP_ACCEPTANCE_THRESHOLD` | 0.90 | default |
| `COMPARE_TIMEOUT_S` (whole request) | 180 s | default |
| `OLLAMA_NUM_CTX` | 8192 | default |

The UI says a comparison "can take up to 90 seconds". The real limit on the
server is 180 s. If a comparison hits it, the server returns HTTP 504.

## End-to-end flow

```
UI: ComparePanel (pick ≥2 pinned papers, optional "refresh")
 │  POST /v1/spaces/{space_id}/compare?refresh=…   body: { paper_ids }
 ▼
api/v1/compare.py  →  CompareService.compare()          (180 s overall limit)
 1. Sort and deduplicate paper IDs → need ≥2, else error 422
 2. Check the space is yours and every paper is pinned to it (else 404)
 3. If not refresh: return the newest saved report for this exact paper set
 4. ProfileStore.get_or_build()   ── one per paper, in parallel
 5. CompareAgent.synthesize()     ── comparison table + commonalities + contradictions
 6. GapAgent.identify_gaps()      ── research gaps
 7. _verify()                     ── reviewer checks steps 5–6
 8. _persist()                    ── saves a ComparisonReport row
 ▼
UI: ComparisonView → table, Commonalities, Contradictions, Gaps, confidence badge
```

```mermaid
flowchart TD
    A[ComparePanel: select ≥2 pinned papers] -->|POST /spaces/:id/compare| B[CompareService.compare]
    B --> C{Valid space and pins?}
    C -- no --> E1[404 / 422]
    C -- yes --> D{refresh = false and saved report exists?}
    D -- yes --> R[Return saved report]
    D -- no --> P[ProfileStore.get_or_build per paper<br/>gemma3, temp 0]
    P --> M[CompareAgent.synthesize<br/>llama3.2:3b → gemma3 → fixed fallback]
    M --> G[GapAgent.identify_gaps<br/>llama3.2:3b → gemma3 → empty list]
    G --> V[Review loop<br/>PeerReviewerAgent gemma3, ≤3 rounds]
    V --> S[Save ComparisonReport]
    S --> U[ComparisonView]
```

Other endpoints:

- `GET /v1/spaces/{space_id}/comparisons`: lists previous reports (id, paper_ids, confidence, date).
- `GET /v1/comparisons/{report_id}`: opens one report. If any paper it references has been deleted, the report is marked `verified=false` and shown with a warning.

## Step details

### Steps 1–3: Validation and saved reports

File: [compare_service.py](../backend/app/services/compare_service.py)

- The saved-report key is the sorted, deduplicated list of paper IDs.
- The space must belong to the current user, and every paper must be pinned to it.
- If `refresh` is false, the newest saved report with the same key is returned without calling any model.

### Step 4: Paper profile

Files: [profile_store.py](../backend/app/services/profile_store.py), prompt
`prompts/templates/profile_extractor/`.

- If a `PaperProfile` is already saved for the paper, it is reused. A refresh does **not** rebuild it.
- Otherwise the input text is assembled in this order:
  1. Title and abstract.
  2. The first 3 chunks.
  3. Chunks whose section name or text contains a section word: `abstract, introduction, method, experiment, evaluation, dataset, result, limitation, conclusion, future`.
  4. The remaining chunks in order.
  5. The total is capped at **12 000 characters**.
- Chunks are chosen by keyword, not by embedding search.
- **Model:** `gemma3` (LARGE tier), temperature 0, JSON mode.
- **Output:** 7 free-text fields: `problem`, `method`, `dataset`, `metrics`, `results`, `limitations`, `future_work`.
- No page numbers, quotes, or table or figure references are kept.

### Step 5: Comparison

Files: [compare_agent.py](../backend/app/agents/compare_agent.py), prompt
`prompts/templates/compare_agent/`.

- **Input:** the profiles only, labelled `P1`, `P2`, … The paper chunks are never sent.
- **Output:**
  - **Dimensions:** `problem, method, dataset, metrics, results, limitations`.
  - **Rows:** one table row per dimension, with one cell per paper.
  - **Commonalities:** `{text, paper_labels}`.
  - **Contradictions:** `{topic, paper_a, paper_a_claim, paper_b, paper_b_claim}`.
- **Tries, in order:**
  1. `llama3.2:3b` (MEDIUM), JSON mode, temperature 0.1.
  2. `gemma3` (LARGE), without JSON mode.
  3. If both fail or return empty, a fixed fallback copies the raw profile fields into the table, with no commonalities or contradictions.
- The JSON parser accepts several response shapes: fenced blocks, trailing commas, singular or plural keys, `output`/`data` wrappers, and cells given directly under `P1`/`P2` instead of nested under `cells`.

### Step 6: Gaps

Files: [gap_agent.py](../backend/app/agents/gap_agent.py), prompt
`prompts/templates/gap_agent/`.

- **Input:** the profiles plus the comparison from step 5.
- **Output:** `{description, category, supporting_paper_labels}`.
- **Categories:** `unexplored_combination`, `unaddressed_limitation`, `missing_baseline`, `under_studied_dataset`, `other`.
- It tries the same two models in the same order as step 5. If both fail, it returns an empty list without any warning.

### Step 7: Verification

Files: [compare_service.py](../backend/app/services/compare_service.py),
[loop.py](../backend/app/verification/loop.py),
[policies.py](../backend/app/verification/policies.py),
[peer_reviewer_agent.py](../backend/app/agents/peer_reviewer_agent.py).

- **Evidence:** each paper's profile text becomes one evidence item, `profile-{paper_id}`.
- **Draft:** each commonality, contradiction and gap becomes one claim citing those evidence items.
- **Reviewer:** `gemma3` (VERIFY tier for rounds 1–2, LARGE for round 3), temperature 0, JSON mode. It labels each claim `SUPPORTED`, `PARTIAL`, `UNSUPPORTED`, `CONTRADICTED` or `MISCITED`, and gives an overall score.
- **Approval:** a result is approved only if all of these hold:
  - The score is at least 0.90.
  - The verdict is `APPROVED`.
  - No claim is `UNSUPPORTED`, `CONTRADICTED` or `MISCITED`.
- **Loop:** at most 3 rounds, within the 120 s review limit.
- **Confidence:** the lower of the reviewer's score and the share of claims labelled `SUPPORTED`.

### Step 8: Saving and display

- **Database:** a `ComparisonReport` row stores the paper_ids, matrix, commonalities, contradictions, gaps, confidence, and `_verification` (`verified`, `low_confidence_warning`).
- **UI:** [space-workspace.tsx](../frontend/components/space-workspace.tsx) (`ComparePanel`, `ComparisonView`) shows:
  - The comparison table.
  - The Commonalities, Contradictions and Gaps sections, each with a share action.
  - A confidence badge.

## What is analysed

| Item | Produced by | Grounded in |
|---|---|---|
| 7 profile fields per paper | Profile extractor (gemma3) | Up to 12 000 characters of paper text |
| 6-row comparison table | CompareAgent | Profiles only |
| Commonalities | CompareAgent | Profiles only |
| Contradictions | CompareAgent | Profiles only |
| Gaps | GapAgent | Profiles + comparison |
| Confidence / verified flag | PeerReviewerAgent | Profiles only |

## Known limitations

1. **Checks are only against the profiles.** A paper is read once, from at most 12 000 characters, when its profile is built. Every later step works on those generated summaries. "Verified" means "agrees with the model's own summary", not "agrees with the PDF".
2. **The review loop cannot improve anything.** `FixedDraftAnswer` and `FixedEvidenceRetriever` always return the same draft and evidence, so extra rounds just re-review the same draft.
3. **No similarity check and no both-papers rule.**
   - No embedder is passed to `VerificationLoopDriver`, so the cosine similarity check never runs.
   - The review question does not contain the words that trigger the rule requiring evidence from both papers (`both`, `shared`, `same`, `commonality`, …). A commonality supported by only one paper is not blocked.
4. **Flagged claims are still shown.** Verification only sets `confidence`, `verified` and the warning. Unsupported findings are still saved and displayed.
5. **The table itself is never checked.** Only commonalities, contradictions and gaps become claims.
6. **Refresh does not rebuild profiles.** A bad profile stays until it is deleted from the database.
7. **Gap failures are silent.** If both models fail, the report shows no gaps and gives no warning.
8. **The UI time estimate is wrong.** The UI says 90 s, while the server allows up to 180 s. A comparison of several papers, each needing a new profile, can hit the limit and return a 504.

## Gap vs. target design ([comparetodos.txt](../comparetodos.txt))

| Target | Current state |
|---|---|
| Per-paper evidence record with quotes, page, section, table/figure IDs | Not implemented; a profile is 7 free-text fields |
| Hypotheses, assumptions, dataset splits and criteria, baselines, statistical tests, uncertainty | Not extracted |
| Retrieve 10–20 relevant chunks per question with EmbeddingGemma | Not used; keyword-based packing of 12 000 characters |
| Numeric and statistical checks in code (Python/R) | Not implemented |
| Figure, table and scanned-PDF analysis (Qwen3-VL) | Not implemented |
| "Apparent contradiction" separate from real contradiction | Not implemented |
| Novelty candidate checked against wider literature | Not implemented |
| Confidence levels shown to users (Verified / Likely gap / Novelty candidate) | Only a single confidence badge |
| Qwen3 8B Q4 as default comparison model | `llama3.2:3b` → `gemma3` |

See [DECISION.md](../backend/evaluations/compare/DECISION.md) for measured
experiments on grounded comparison that were not merged.
