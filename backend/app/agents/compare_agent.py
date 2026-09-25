import json
import logging
import re

from app.llm.model_router import ModelTier
from app.prompts.loader import PromptLoader
from app.schemas.comparison import Commonality, ComparisonMatrix, Contradiction, MatrixRow

logger = logging.getLogger(__name__)


def _repair_json(text: str) -> str:
    return re.sub(r",\s*([}\]])", r"\1", text.strip())


def _extract_json(text: str):
    candidates = [text.strip()]
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.S | re.I)
    if fenced:
        candidates.append(fenced.group(1).strip())
    for opener, closer in (("[", "]"), ("{", "}")):
        start = text.find(opener)
        end = text.rfind(closer)
        if start != -1 and end > start:
            candidates.append(text[start : end + 1])
    last_error = None
    for candidate in candidates:
        try:
            return json.loads(_repair_json(candidate))
        except Exception as exc:
            last_error = exc
    raise ValueError(f"Could not parse JSON response: {last_error}")


def _paper_label_map(profiles) -> dict[str, str]:
    return {f"P{i + 1}": str(profile.paper_id) for i, profile in enumerate(profiles)}


def _profile_payloads(profiles) -> list[dict]:
    payloads = []
    labels = _paper_label_map(profiles)
    for label, profile in zip(labels, profiles, strict=True):
        payloads.append(
            {
                "label": label,
                "paper_id": str(profile.paper_id),
                "title": getattr(profile, "paper_title", None) or str(profile.paper_id),
                "problem": profile.problem,
                "method": profile.method,
                "dataset": profile.dataset,
                "metrics": profile.metrics,
                "results": profile.results,
                "limitations": profile.limitations,
                "future_work": profile.future_work,
            }
        )
    return payloads


class CompareAgent:
    name = "compare_agent"

    def __init__(self, llm=None, router=None, prompts: PromptLoader | None = None):
        self.llm = llm
        self.router = router
        self.prompts = prompts or PromptLoader()

    async def synthesize(self, profiles: list) -> ComparisonMatrix:
        label_map = _paper_label_map(profiles)
        if self.llm and self.router:
            system = self.prompts.render("compare_agent/system.jinja")
            user = self.prompts.render("compare_agent/user.jinja", profiles=_profile_payloads(profiles))
            messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
            # Small local models are unreliable here: some return a bare "{}" under
            # JSON mode. Try the synthesis tier, then retry without JSON mode (the
            # parser handles fenced output), then fall back to a deterministic matrix.
            for model_tier, json_format in ((ModelTier.MEDIUM, True), (ModelTier.LARGE, False)):
                try:
                    raw = await self.llm.chat(messages, self.router.model_for(model_tier), temperature=0.1, json_format=json_format)
                    matrix = self._parse(raw, label_map)
                except Exception:
                    logger.warning("Compare synthesis failed on tier %s", model_tier, exc_info=True)
                    continue
                if matrix.rows or matrix.commonalities or matrix.contradictions:
                    return matrix
                logger.warning("Compare synthesis returned an empty matrix on tier %s", model_tier)
            logger.warning("Compare synthesis degraded to the deterministic profile matrix")
        return self._fallback(profiles, label_map)

    def _parse(self, raw: str, label_map: dict[str, str]) -> ComparisonMatrix:
        obj = _extract_json(raw)
        if not isinstance(obj, dict):
            raise ValueError("compare agent JSON must be an object")
        obj = {str(k).lower(): v for k, v in obj.items()}
        rows = []
        for row in obj.get("rows") or []:
            if isinstance(row, dict):
                rows.append(MatrixRow(dimension=str(row.get("dimension", "")).strip(), cells={str(k): str(v) for k, v in (row.get("cells") or {}).items()}))
        dimensions = [str(d) for d in (obj.get("dimensions") or [r.dimension for r in rows]) if str(d)]
        commonalities = []
        for item in obj.get("commonalities") or []:
            if isinstance(item, dict):
                labels = [str(v) for v in item.get("paper_labels", []) if str(v) in label_map]
                commonalities.append(Commonality(text=str(item.get("text", "")).strip(), paper_labels=labels, paper_ids=[label_map[v] for v in labels]))
        contradictions = []
        for item in obj.get("contradictions") or []:
            if isinstance(item, dict):
                a, b = str(item.get("paper_a", "")), str(item.get("paper_b", ""))
                contradictions.append(
                    Contradiction(
                        topic=str(item.get("topic", "")).strip(),
                        paper_a=a,
                        paper_a_claim=str(item.get("paper_a_claim", "")).strip(),
                        paper_b=b,
                        paper_b_claim=str(item.get("paper_b_claim", "")).strip(),
                        paper_a_id=label_map.get(a),
                        paper_b_id=label_map.get(b),
                    )
                )
        return ComparisonMatrix(dimensions=dimensions, rows=rows, commonalities=commonalities, contradictions=contradictions, paper_label_map=label_map)

    def _fallback(self, profiles: list, label_map: dict[str, str]) -> ComparisonMatrix:
        dimensions = ["problem", "method", "dataset", "metrics", "results", "limitations"]
        labels = list(label_map)
        rows = [MatrixRow(dimension=dim, cells={label: str(getattr(profile, dim) or "") for label, profile in zip(labels, profiles, strict=True)}) for dim in dimensions]
        return ComparisonMatrix(dimensions=dimensions, rows=rows, commonalities=[], contradictions=[], paper_label_map=label_map)
