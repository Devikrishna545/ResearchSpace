import json
import logging
import re

from app.llm.model_router import ModelTier
from app.prompts.loader import PromptLoader
from app.schemas.comparison import Commonality, ComparisonMatrix, Contradiction, MatrixRow
from app.utils.model_json import field, list_items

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
        if all(field(obj, name, *aliases) is None for name, aliases in
               (("rows", ("row",)), ("commonalities", ("commonality",)), ("contradictions", ("contradiction",)))):
            wrapped = field(obj, "output", "data")
            if isinstance(wrapped, dict):
                obj = wrapped
        rows = []
        row_values = field(obj, "rows", "row")
        if isinstance(row_values, dict):
            row_values = [row_values]
        if row_values is None and isinstance(field(obj, "dimension"), str):
            row_values = [obj]
        for row in row_values if isinstance(row_values, list) else []:
            if not isinstance(row, dict):
                continue
            dimension = field(row, "dimension")
            cells = field(row, "cells")
            if not isinstance(cells, dict):
                cells = {label: field(row, label) for label in label_map if field(row, label) is not None}
            if isinstance(dimension, str) and isinstance(cells, dict):
                rendered = {}
                for label, value in cells.items():
                    text = field(value, "text") if isinstance(value, dict) else value
                    if text is not None:
                        rendered[label] = str(text)
                rows.append(MatrixRow(dimension=dimension.strip(), cells=rendered))
        listed = field(obj, "dimensions")
        if isinstance(listed, str):
            listed = [listed]
        dimensions = [str(d) for d in (listed if isinstance(listed, list) and listed else
                                      [r.dimension for r in rows]) if str(d)]
        # A per-label map without a named dimension is not a matrix row. It can
        # still carry an explicitly stated commonality.
        commonalities = []
        for item in list_items(obj, "commonalities", aliases=("commonality",), text_key="text"):
            if isinstance(item, dict):
                supplied = field(item, "paper_labels")
                labels = [str(v) for v in supplied if str(v) in label_map] if isinstance(supplied, list) else []
                text = field(item, "text")
                if text is not None:
                    commonalities.append(Commonality(text=str(text).strip(), paper_labels=labels, paper_ids=[label_map[v] for v in labels]))
        contradictions = []
        for item in list_items(obj, "contradictions", aliases=("contradiction",)):
            if isinstance(item, dict):
                a, b = str(field(item, "paper_a") or ""), str(field(item, "paper_b") or "")
                topic = field(item, "topic")
                a_claim = field(item, "paper_a_claim")
                b_claim = field(item, "paper_b_claim")
                contradictions.append(
                    Contradiction(
                        topic=str(topic or "").strip(),
                        paper_a=a,
                        paper_a_claim=str(a_claim or "").strip(),
                        paper_b=b,
                        paper_b_claim=str(b_claim or "").strip(),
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
