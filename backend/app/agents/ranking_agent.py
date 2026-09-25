from app.schemas.search import RankedPaper
from app.sources.taxonomy import DOMAIN_TAGS
from app.utils.text import tokenize


class RankingAgent:
    async def rank(self, papers, topic: str, domain_tags: list[str] | None = None):
        q = set(tokenize(topic))
        active_tags = domain_tags or []
        ranked = []
        for p in papers:
            overlap = len(q & set(tokenize(" ".join([p.title, p.abstract or ""])))) / max(1, len(q))
            base = overlap + min(p.citation_count, 1000) / 10000 + (0.05 if p.pdf_url or p.oa_status else 0)
            boost, reasons = self._domain_boost(p, active_tags)
            explanation = "keyword+citation+OA heuristic"
            if p.source == "web":
                base -= 0.15
                explanation += "; web result penalty to keep scholarly matches first"
            if boost:
                explanation += f"; domain boost ({', '.join(reasons)})"
            ranked.append(RankedPaper(paper=p, score=base + boost, rank_explanation=explanation))
        return sorted(ranked, key=lambda r: r.score, reverse=True)

    def _domain_boost(self, paper, tags: list[str]) -> tuple[float, list[str]]:
        boost = 0.0
        reasons: list[str] = []
        haystack = " ".join([paper.source or "", paper.venue or "", paper.abstract or "", paper.title or ""]).lower()
        categories = set((paper.raw_payload or {}).get("categories") or [])
        primary = (paper.raw_payload or {}).get("primary_category")
        if primary:
            categories.add(primary)
        for tag in tags:
            item = DOMAIN_TAGS.get(tag)
            if not item:
                continue
            matched = False
            source_boost = 0.0
            if item.pubmed_relevant and paper.source == "pubmed":
                matched = True
                source_boost = 0.20
            elif item.pubmed_relevant and any(word in haystack for word in ("medical", "clinical", "health", "journal of medicine", "pubmed")):
                matched = True
                source_boost = 0.08
            if not matched and item.arxiv_categories:
                for category in item.arxiv_categories:
                    prefix = category[:-1] if category.endswith("*") else category
                    if any(c == category or (category.endswith("*") and c.startswith(prefix)) for c in categories):
                        matched = True
                        break
            if not matched and item.query_terms:
                matched = any(term.lower() in haystack for term in item.query_terms)
            if matched:
                boost += source_boost or 0.08
                reasons.append(f"#{tag}")
        return min(boost, 0.24), reasons
