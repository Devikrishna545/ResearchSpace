# Identifiable-paper ranking evaluation

`ranking_queries.json` fixes 24 arXiv-identified targets in advance: eight
exact-title, eight descriptive, and eight vocabulary-mismatch queries. Matching
uses canonical arXiv IDs or DOIs, **never title similarity**. The vocabulary
mismatch category exposes weaknesses that deterministic lexical ranking may not
fix; do not drop its missing-target queries.

From `backend`, run:

```powershell
.\.venv\Scripts\python.exe -m scripts.eval_ranking snapshot --report evaluations/reports/baseline.json
.\.venv\Scripts\python.exe -m scripts.eval_ranking cached --compare-to evaluations/reports/baseline.json
.\.venv\Scripts\python.exe -m scripts.eval_ranking live
```

`snapshot` runs the same QueryPlanner → SourceRegistry fan-out → Normalizer →
Deduplicator → RankingAgent path as discovery (without cutting the results off
before evaluation). It fetches 20 candidates per source and waits at least
3.2 seconds between fresh queries. It writes one candidate file per query plus
a checksummed manifest under ignored `backend\data\ranking-eval\`. Interrupted
snapshots resume without refetching completed queries; a completed snapshot
cannot be silently overwritten. These local fixtures may contain source
abstracts and should **not** be committed or shared. `cached` verifies fixture
hashes and performs no API requests. `live` re-fetches for reality checks
without changing the frozen fixtures. For a consented OpenAlex search, the
optional `--consented-user <user-id>` flag reads only that member's granted
address locally; the address is never written to fixtures, metrics or output.
Without the flag OpenAlex stays unidentified, even if an admin opted in.

Reports count targets absent from the candidate set separately from targets
present but ranked below 10 or 20. Recall@10, recall@20 and MRR use **all**
queries (absent target = miss/zero reciprocal rank); median and mean rank
apply only to present targets and are labeled accordingly. The per-query table
reports candidate count, presence and target rank. Use `cached --compare-to
<earlier-report>` for rank-before/rank-after deltas on the **same** fixtures;
never interpret changes between independently fetched live candidate sets as
isolated ranking improvements.
