import asyncio
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select

from app.agents.answer_agent import AnswerAgent
from app.agents.compare_agent import CompareAgent
from app.agents.gap_agent import GapAgent
from app.agents.peer_reviewer_agent import PeerReviewerAgent
from app.agents.refinement_controller import RefinementController
from app.core.config import Settings
from app.core.dependencies import SessionLocal
from app.core.auth import owner_id
from app.llm.model_router import ModelRouter
from app.llm.ollama_client import get_ollama_client
from app.models.comparison_report import ComparisonReport
from app.models.paper_profile import PaperProfile
from app.models.pin import Pin
from app.models.paper import Paper
from app.models.research_space import ResearchSpace
from app.schemas.chat import Claim, Draft, EvidenceSet, ScoredChunk
from app.schemas.comparison import ComparisonMatrix, ComparisonReportDTO, ComparisonReportSummary, Gap
from app.services.profile_store import PROFILE_FIELDS, ProfileStore
from app.utils.retry import retry_sqlite_locked
from app.verification.loop import VerificationLoopDriver
from app.verification.policies import LoopPolicies


class FixedEvidenceRetriever:
    def __init__(self, evidence: EvidenceSet):
        self.evidence = evidence

    async def retrieve(self, space_id, question, scope=None, extra_queries=None):
        return self.evidence.model_copy(update={"query": question})


class FixedDraftAnswer:
    def __init__(self, draft: Draft):
        self.draft = draft

    async def generate(self, question, evidence, feedback_history=None):
        return self.draft


class CompareService:
    def __init__(
        self,
        settings: Settings,
        profile_store: ProfileStore | None = None,
        compare_agent: CompareAgent | None = None,
        gap_agent: GapAgent | None = None,
        reviewer_agent: PeerReviewerAgent | None = None,
    ):
        self.settings = settings
        llm = get_ollama_client()
        router = ModelRouter(settings)
        self.profile_store = profile_store or ProfileStore(settings=settings, llm=llm, router=router)
        self.compare_agent = compare_agent or CompareAgent(llm=llm, router=router)
        self.gap_agent = gap_agent or GapAgent(llm=llm, router=router)
        self.reviewer_agent = reviewer_agent or PeerReviewerAgent(llm=llm, router=router)

    async def compare(self, space_id: str, paper_ids: list[str], refresh: bool = False) -> ComparisonReportDTO:
        key = self._cache_key(paper_ids)
        if len(key) < 2:
            raise HTTPException(status_code=422, detail="at least two distinct paper_ids are required")
        async with asyncio.timeout(self.settings.compare_timeout_s):
            await self._validate(space_id, key)
            if not refresh:
                cached = await self._get_cached(space_id, key)
                if cached:
                    return self._to_dto(cached)
            profiles = await asyncio.gather(*(self.profile_store.get_or_build(paper_id) for paper_id in key))
            matrix = await self.compare_agent.synthesize(list(profiles))
            gaps = await self.gap_agent.identify_gaps(list(profiles), matrix)
            verification = await self._verify(space_id, profiles, matrix, gaps)
            report = await self._persist(space_id, key, matrix, gaps, verification)
            return self._to_dto(report)

    async def list_reports(self, space_id: str) -> list[ComparisonReportSummary]:
        async with SessionLocal() as session:
            if not await session.scalar(select(ResearchSpace.id).where(ResearchSpace.id == space_id, ResearchSpace.user_id == owner_id()).limit(1)):
                raise HTTPException(status_code=404, detail="space not found")
            rows = (await session.execute(select(ComparisonReport).where(ComparisonReport.space_id == space_id).order_by(ComparisonReport.generated_at.desc()))).scalars().all()
        return [ComparisonReportSummary(id=row.id, paper_ids=row.paper_ids, confidence=row.confidence, generated_at=row.generated_at) for row in rows]

    async def get_report(self, report_id: str) -> ComparisonReportDTO:
        async with SessionLocal() as session:
            row = await session.scalar(select(ComparisonReport).join(ResearchSpace, ComparisonReport.space_id == ResearchSpace.id).where(ComparisonReport.id == report_id, ResearchSpace.user_id == owner_id()))
            if not row:
                raise HTTPException(status_code=404, detail="comparison report not found")
            referenced = set(row.paper_ids or [])
            available = set((await session.scalars(select(Paper.id).where(Paper.id.in_(referenced), Paper.owner_id == owner_id()))).all())
        result = self._to_dto(row)
        if referenced - available:
            return result.model_copy(update={"verified": False, "low_confidence_warning": "Legacy report references missing paper evidence; do not treat its findings as verified."})
        return result

    def _cache_key(self, paper_ids: list[str]) -> list[str]:
        return sorted({str(pid) for pid in paper_ids if str(pid).strip()})

    async def _validate(self, space_id: str, paper_ids: list[str]) -> None:
        async with SessionLocal() as session:
            if not await session.scalar(select(ResearchSpace.id).where(ResearchSpace.id == space_id, ResearchSpace.user_id == owner_id()).limit(1)):
                raise HTTPException(status_code=404, detail="space not found")
            pinned = set((await session.execute(select(Pin.paper_id).join(Paper, Paper.id == Pin.paper_id).where(Pin.space_id == space_id, Pin.paper_id.in_(paper_ids), Paper.owner_id == owner_id()))).scalars().all())
        missing = [pid for pid in paper_ids if pid not in pinned]
        if missing:
            raise HTTPException(status_code=404, detail=f"paper not pinned to space: {', '.join(missing)}")

    async def _get_cached(self, space_id: str, key: list[str]) -> ComparisonReport | None:
        async with SessionLocal() as session:
            # Newest first: a refreshed report must supersede earlier ones for the same paper set.
            rows = (await session.execute(select(ComparisonReport).where(ComparisonReport.space_id == space_id).order_by(ComparisonReport.generated_at.desc()))).scalars().all()
        for row in rows:
            if list(row.paper_ids or []) == key:
                return row
        return None

    async def _verify(self, space_id: str, profiles: list[PaperProfile], matrix: ComparisonMatrix, gaps: list[Gap]):
        evidence = self._profile_evidence(profiles)
        draft = self._conclusion_draft(matrix, gaps)
        policies = LoopPolicies(self.settings.loop_max_iterations, self.settings.loop_wall_clock_cap_ms, self.settings.loop_acceptance_threshold)
        driver = VerificationLoopDriver(FixedEvidenceRetriever(evidence), FixedDraftAnswer(draft), self.reviewer_agent, RefinementController(policies))
        return await driver.run(space_id, "Verify this comparison and gap analysis against the paper profiles.")

    def _profile_evidence(self, profiles: list[PaperProfile]) -> EvidenceSet:
        chunks = []
        for profile in profiles:
            text = self._profile_text(profile)
            title = getattr(profile, "paper_title", None) or str(profile.paper_id)
            chunks.append(ScoredChunk(chunk_id=f"profile-{profile.paper_id}", paper_id=profile.paper_id, text=text, source=title, metadata={"title": title}))
        return EvidenceSet(chunks=chunks)

    def _profile_text(self, profile: PaperProfile) -> str:
        title = getattr(profile, "paper_title", None) or str(profile.paper_id)
        lines = [f"Title: {title}", f"Paper ID: {profile.paper_id}"]
        for field in PROFILE_FIELDS:
            lines.append(f"{field}: {getattr(profile, field) or ''}")
        return "\n".join(lines)

    def _conclusion_draft(self, matrix: ComparisonMatrix, gaps: list[Gap]) -> Draft:
        claims = []
        texts = []

        def add(text: str, paper_ids: list[str]):
            cited = [f"profile-{pid}" for pid in paper_ids if pid]
            claim_text = f"{text} " + " ".join(f"[{cid}]" for cid in cited)
            claims.append(Claim(claim_id=f"c{len(claims) + 1}", text=text, cited_chunk_ids=cited))
            texts.append(claim_text.strip())

        for item in matrix.commonalities:
            add(f"Commonality: {item.text}", item.paper_ids)
        for item in matrix.contradictions:
            add(f"Contradiction on {item.topic}: {item.paper_a_claim} vs {item.paper_b_claim}", [pid for pid in [item.paper_a_id, item.paper_b_id] if pid])
        for item in gaps:
            add(f"Gap ({item.category}): {item.description}", item.supporting_paper_ids)
        if not claims:
            add("The comparison matrix summarizes the selected paper profiles.", list(matrix.paper_label_map.values()))
        return Draft(text=" ".join(texts), claims=claims)

    async def _persist(self, space_id: str, key: list[str], matrix: ComparisonMatrix, gaps: list[Gap], verification) -> ComparisonReport:
        matrix_json = matrix.model_dump(mode="json", exclude={"commonalities", "contradictions"})
        matrix_json["_verification"] = {"verified": verification.verified, "low_confidence_warning": verification.low_confidence_warning}
        async def op():
            async with SessionLocal() as session:
                report = ComparisonReport(
                    id=str(uuid4()),
                    space_id=space_id,
                    paper_ids=key,
                    matrix=matrix_json,
                    commonalities=[c.model_dump(mode="json") for c in matrix.commonalities],
                    contradictions=[c.model_dump(mode="json") for c in matrix.contradictions],
                    gaps=[g.model_dump(mode="json") for g in gaps],
                    confidence=verification.confidence,
                )
                session.add(report)
                await session.commit()
                return report
        return await retry_sqlite_locked(op)

    def _to_dto(self, row: ComparisonReport) -> ComparisonReportDTO:
        matrix = dict(row.matrix or {})
        meta = matrix.pop("_verification", {})
        paper_labels = matrix.pop("paper_label_map", {})
        verified = bool(meta.get("verified", row.confidence >= self.settings.loop_acceptance_threshold))
        return ComparisonReportDTO(
            id=row.id,
            space_id=row.space_id,
            paper_ids=row.paper_ids,
            matrix=matrix,
            commonalities=row.commonalities or [],
            contradictions=row.contradictions or [],
            gaps=row.gaps or [],
            confidence=row.confidence,
            verified=verified,
            low_confidence_warning=meta.get("low_confidence_warning"),
            paper_labels=paper_labels,
            generated_at=row.generated_at,
        )
