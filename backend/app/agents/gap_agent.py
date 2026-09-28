import logging

from app.agents.compare_agent import _extract_json, _paper_label_map, _profile_payloads
from app.llm.model_router import ModelTier
from app.prompts.loader import PromptLoader
from app.schemas.comparison import Gap
from app.utils.model_json import field, list_items

logger = logging.getLogger(__name__)


class GapAgent:
    name = "gap_agent"

    def __init__(self, llm=None, router=None, prompts: PromptLoader | None = None):
        self.llm = llm
        self.router = router
        self.prompts = prompts or PromptLoader()

    async def identify_gaps(self, profiles: list, matrix) -> list[Gap]:
        label_map = _paper_label_map(profiles)
        if self.llm and self.router:
            system = self.prompts.render("gap_agent/system.jinja")
            user = self.prompts.render("gap_agent/user.jinja", profiles=_profile_payloads(profiles), matrix=matrix.model_dump(mode="json"))
            messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
            # Same degradation strategy as CompareAgent: some local models emit a bare
            # "{}" under JSON mode, so retry without it before giving up.
            for model_tier, json_format in ((ModelTier.MEDIUM, True), (ModelTier.LARGE, False)):
                try:
                    raw = await self.llm.chat(messages, self.router.model_for(model_tier), temperature=0.1, json_format=json_format)
                    gaps = self._parse(raw, label_map)
                except Exception:
                    logger.warning("Gap analysis failed on tier %s", model_tier, exc_info=True)
                    continue
                if gaps:
                    return gaps
                logger.warning("Gap analysis returned no gaps on tier %s", model_tier)
        return []

    def _parse(self, raw: str, label_map: dict[str, str]) -> list[Gap]:
        obj = _extract_json(raw)
        if isinstance(obj, dict) and field(obj, "gaps") == [] and field(obj, "items"):
            obj = {"gaps": field(obj, "items")}
        gaps = []
        for item in list_items(obj, "gaps", aliases=("gap",), text_key="description"):
            supplied = field(item, "supporting_paper_labels")
            labels = [str(v) for v in supplied if str(v) in label_map] if isinstance(supplied, list) else []
            description = field(item, "description")
            if description is None:
                continue
            gaps.append(
                Gap(
                    description=str(description).strip(),
                    category=str(field(item, "category") or "research_gap").strip(),
                    supporting_paper_labels=labels,
                    supporting_paper_ids=[label_map[v] for v in labels],
                )
            )
        return gaps
