from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.agents.compare_agent import _extract_json
from app.core.config import Settings, get_settings
from app.core.dependencies import SessionLocal
from app.core.auth import owner_id
from fastapi import HTTPException
from app.core.exceptions import LLMUnavailableError
from app.llm.model_router import ModelRouter, ModelTier
from app.llm.ollama_client import get_ollama_client
from app.models.chunk import Chunk
from app.models.paper import Paper
from app.models.paper_profile import PaperProfile
from app.prompts.loader import PromptLoader
from app.utils.retry import retry_sqlite_locked
from app.utils.model_json import field


SECTION_CUES = ("abstract", "introduction", "method", "experiment", "evaluation", "dataset", "result", "limitation", "conclusion", "future")
PROFILE_FIELDS = ("problem", "method", "dataset", "metrics", "results", "limitations", "future_work")


class ProfileStore:
    def __init__(self, settings: Settings | None = None, llm=None, router=None, prompts: PromptLoader | None = None, char_budget: int = 12000):
        self.settings = settings or get_settings()
        self.llm = llm or get_ollama_client()
        self.router = router or ModelRouter(self.settings)
        self.prompts = prompts or PromptLoader()
        self.char_budget = char_budget

    async def get_or_build(self, paper_id: str) -> PaperProfile:
        existing = await self._get_existing(paper_id)
        if existing:
            return existing
        chunks, title, abstract = await self._load_source_text(paper_id)
        context = self._pack_context(chunks, title, abstract)
        if not context.strip():
            context = f"{title}\n\n{abstract or ''}".strip()
        data = await self._extract(paper_id, title, context)
        return await self._persist(paper_id, title, data)

    async def _get_existing(self, paper_id: str) -> PaperProfile | None:
        async with SessionLocal() as session:
            row = (await session.execute(select(PaperProfile, Paper.title).join(Paper, Paper.id == PaperProfile.paper_id).where(PaperProfile.paper_id == paper_id, Paper.owner_id == owner_id()).limit(1))).first()
            if not row:
                return None
            profile, title = row
            setattr(profile, "paper_title", title)
            return profile

    async def _load_source_text(self, paper_id: str):
        async with SessionLocal() as session:
            paper = await session.scalar(select(Paper).where(Paper.id == paper_id, Paper.owner_id == owner_id()))
            if not paper:
                raise HTTPException(404, "Resource not found")
            chunks = (await session.execute(select(Chunk).where(Chunk.paper_id == paper_id).order_by(Chunk.ordinal))).scalars().all()
            return chunks, paper.title, paper.abstract

    def _pack_context(self, chunks: list[Chunk], title: str, abstract: str | None) -> str:
        selected = []
        seen = set()
        for chunk in chunks[:3]:
            selected.append(chunk)
            seen.add(chunk.id)
        for chunk in chunks:
            haystack = f"{chunk.section or ''}\n{chunk.text}".lower()
            if chunk.id not in seen and any(cue in haystack for cue in SECTION_CUES):
                selected.append(chunk)
                seen.add(chunk.id)
        for chunk in chunks:
            if chunk.id not in seen:
                selected.append(chunk)
                seen.add(chunk.id)

        parts = [f"Title: {title}"]
        if abstract:
            parts.append(f"Abstract: {abstract}")
        used = sum(len(p) for p in parts)
        for chunk in selected:
            section = f" section={chunk.section}" if chunk.section else ""
            piece = f"\n[chunk {chunk.id}{section}]\n{chunk.text}"
            if used + len(piece) > self.char_budget:
                remaining = max(0, self.char_budget - used)
                if remaining > 200:
                    parts.append(piece[:remaining])
                break
            parts.append(piece)
            used += len(piece)
        return "\n\n".join(parts)

    async def _extract(self, paper_id: str, title: str, context: str) -> dict[str, str]:
        try:
            system = self.prompts.render("profile_extractor/system.jinja")
            user = self.prompts.render("profile_extractor/user.jinja", paper_id=paper_id, title=title, context=context)
            raw = await self.llm.chat(
                [{"role": "system", "content": system}, {"role": "user", "content": user}],
                self.router.model_for(ModelTier.LARGE),
                temperature=0.0,
                json_format=True,
            )
        except LLMUnavailableError:
            raise
        obj = _extract_json(raw)
        if not isinstance(obj, dict):
            raise ValueError("profile extractor JSON must be an object")
        for _ in range(2):
            profile = field(obj, "profile", "data", "output")
            if not isinstance(profile, dict):
                break
            obj = profile
        return {name: str(value).strip() if (value := field(obj, name)) is not None
                and not isinstance(value, (dict, list)) else "" for name in PROFILE_FIELDS}

    async def _persist(self, paper_id: str, title: str, data: dict[str, str]) -> PaperProfile:
        async def op():
            async with SessionLocal() as session:
                if not await session.scalar(select(Paper.id).where(Paper.id == paper_id, Paper.owner_id == owner_id())):
                    raise HTTPException(404, "Resource not found")
                existing = await session.scalar(select(PaperProfile).where(PaperProfile.paper_id == paper_id).limit(1))
                if existing:
                    setattr(existing, "paper_title", title)
                    return existing
                profile = PaperProfile(id=str(uuid4()), paper_id=paper_id, **data)
                session.add(profile)
                try:
                    await session.commit()
                except IntegrityError:
                    await session.rollback()
                    winner = await session.scalar(select(PaperProfile).where(PaperProfile.paper_id == paper_id).limit(1))
                    if winner:
                        setattr(winner, "paper_title", title)
                        return winner
                    raise
                setattr(profile, "paper_title", title)
                return profile

        return await retry_sqlite_locked(op)
