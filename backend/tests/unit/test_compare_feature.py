import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.agents.compare_agent import CompareAgent
from app.agents.gap_agent import GapAgent
from app.core.config import Settings
from app.core.dependencies import configure_sqlite_pragmas
from app.models import Base
from app.models.chunk import Chunk
from app.models.comparison_report import ComparisonReport
from app.models.paper import Paper
from app.models.paper_profile import PaperProfile
from app.models.pin import Pin
from app.models.research_space import ResearchSpace
from app.models.user import User
from app.schemas.verification import ClaimFinding, ClaimStatus, ReviewVerdict, VerdictType
from app.services import compare_service, profile_store
from app.services.compare_service import CompareService, FixedEvidenceRetriever
from app.services.profile_store import ProfileStore


@pytest.fixture
async def db(tmp_path, monkeypatch):
    engine = configure_sqlite_pragmas(create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'compare.db'}", future=True))
    session_local = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with session_local() as session:
        session.add(User(id="test-owner", email="owner@example.com", is_admin=False))
        await session.commit()
    for module in (profile_store, compare_service):
        monkeypatch.setattr(module, "SessionLocal", session_local, raising=False)
    yield session_local
    await engine.dispose()


class FakeProfileLLM:
    def __init__(self):
        self.calls = 0

    async def chat(self, messages, model, temperature=0.0, json_format=False):
        self.calls += 1
        return '{"problem":"p","method":"m","dataset":"d","metrics":"acc","results":"good","limitations":"small","future_work":"scale",}'


class FakeRouter:
    def model_for(self, tier):
        return "fake"


async def seed_space_papers(db, paper_ids=("p1", "p2")):
    async with db() as session:
        session.add(ResearchSpace(id="s1", user_id="test-owner", name="S"))
        for pid in paper_ids:
            session.add(Paper(id=pid, owner_id="test-owner", title=f"Paper {pid}", authors=[], abstract=f"Abstract {pid}", raw_payload={}))
        await session.flush()
        for pid in paper_ids:
            session.add(Pin(id=f"pin-{pid}", space_id="s1", paper_id=pid))
        await session.commit()


async def test_profile_store_builds_persists_and_reuses(db):
    await seed_space_papers(db, ("p1",))
    async with db() as session:
        session.add(Chunk(id="c1", paper_id="p1", ordinal=0, section="Methods", text="Method and result text", embedding_json=[1.0]))
        await session.commit()
    llm = FakeProfileLLM()
    store = ProfileStore(settings=Settings(), llm=llm, router=FakeRouter())

    first = await store.get_or_build("p1")
    second = await store.get_or_build("p1")

    assert first.problem == "p"
    assert second.id == first.id
    assert llm.calls == 1
    async with db() as session:
        assert await session.scalar(select(PaperProfile.problem).where(PaperProfile.paper_id == "p1")) == "p"


def profiles():
    return [
        SimpleNamespace(paper_id="p1", paper_title="A", problem="prob1", method="m1", dataset="d1", metrics="acc", results="r1", limitations="l1", future_work="f1"),
        SimpleNamespace(paper_id="p2", paper_title="B", problem="prob2", method="m2", dataset="d2", metrics="f1", results="r2", limitations="l2", future_work="f2"),
    ]


class FakeLLM:
    def __init__(self, outputs):
        self.outputs = list(outputs)

    async def chat(self, *args, **kwargs):
        return self.outputs.pop(0)


async def test_compare_agent_tolerant_json_and_label_mapping():
    payload = {
        "dimensions": ["problem", "method"],
        "rows": [{"dimension": "problem", "cells": {"P1": "prob1", "P2": "prob2"}}],
        "commonalities": [{"text": "both evaluate", "paper_labels": ["P1", "P2"]}],
        "contradictions": [{"topic": "metric", "paper_a": "P1", "paper_a_claim": "accuracy", "paper_b": "P2", "paper_b_claim": "f1"}],
    }
    raws = [json.dumps(payload), "Here is JSON:\n```json\n" + json.dumps(payload) + "\n```", json.dumps(payload)[:-1] + ",}"]
    for raw in raws:
        matrix = await CompareAgent(llm=FakeLLM([raw]), router=FakeRouter()).synthesize(profiles())
        assert matrix.paper_label_map == {"P1": "p1", "P2": "p2"}
        assert matrix.commonalities[0].paper_ids == ["p1", "p2"]
        assert matrix.contradictions[0].paper_a_id == "p1"


async def test_gap_agent_tolerant_json_and_label_mapping():
    raw = 'Prose before [{"description":"missing baseline","category":"missing_baseline","supporting_paper_labels":["P1",]},] after'
    gaps = await GapAgent(llm=FakeLLM([raw]), router=FakeRouter()).identify_gaps(profiles(), await CompareAgent().synthesize(profiles()))
    assert gaps[0].description == "missing baseline"
    assert gaps[0].supporting_paper_ids == ["p1"]


class FakeProfileStore:
    def __init__(self):
        self.calls = []

    async def get_or_build(self, paper_id):
        self.calls.append(paper_id)
        profile = SimpleNamespace(
            paper_id=paper_id,
            paper_title=f"Paper {paper_id}",
            problem="p",
            method="m",
            dataset="d",
            metrics="acc",
            results="r",
            limitations="l",
            future_work="f",
        )
        return profile


class CountingCompareAgent:
    def __init__(self):
        self.calls = 0

    async def synthesize(self, profiles):
        self.calls += 1
        return await CompareAgent().synthesize(profiles)


class CountingGapAgent:
    def __init__(self):
        self.calls = 0

    async def identify_gaps(self, profiles, matrix):
        self.calls += 1
        return []


class ApprovingReviewer:
    async def review(self, question, evidence, draft, iteration=1):
        return ReviewVerdict(
            verdict=VerdictType.APPROVED,
            overall_score=1.0,
            claims=[ClaimFinding(claim_id=claim.claim_id, status=ClaimStatus.SUPPORTED, cited_chunk_ids=claim.cited_chunk_ids) for claim in draft.claims],
        )


async def test_compare_service_validation_cache_refresh_and_paper_set(db):
    await seed_space_papers(db, ("p1", "p2", "p3"))
    async with db() as session:
        session.add(ComparisonReport(id="cached", space_id="s1", paper_ids=["p1", "p2"], matrix={"dimensions": [], "rows": [], "paper_label_map": {"P1": "p1", "P2": "p2"}, "_verification": {"verified": True}}, confidence=0.9))
        await session.commit()
    profiles_store = FakeProfileStore()
    cmp = CountingCompareAgent()
    gap = CountingGapAgent()
    service = CompareService(Settings(loop_wall_clock_cap_ms=1000), profile_store=profiles_store, compare_agent=cmp, gap_agent=gap, reviewer_agent=ApprovingReviewer())

    with pytest.raises(HTTPException) as too_few:
        await service.compare("s1", ["p1"])
    assert too_few.value.status_code == 422
    with pytest.raises(HTTPException) as unpinned:
        await service.compare("s1", ["p1", "missing"])
    assert unpinned.value.status_code == 404

    cached = await service.compare("s1", ["p2", "p1"])
    assert cached.id == "cached"
    assert cmp.calls == 0

    refreshed = await service.compare("s1", ["p1", "p2"], refresh=True)
    assert refreshed.id != "cached"
    assert cmp.calls == 1 and gap.calls == 1

    missed = await service.compare("s1", ["p1", "p3"])
    assert missed.paper_ids == ["p1", "p3"]
    assert cmp.calls == 2


async def test_fixed_evidence_retriever_and_verification_wiring(db):
    await seed_space_papers(db, ("p1", "p2"))
    service = CompareService(Settings(loop_wall_clock_cap_ms=1000), profile_store=FakeProfileStore(), compare_agent=CountingCompareAgent(), gap_agent=CountingGapAgent(), reviewer_agent=ApprovingReviewer())
    response = await service.compare("s1", ["p1", "p2"], refresh=True)
    assert response.confidence > 0
    assert response.verified is True
    evidence = await FixedEvidenceRetriever(compare_service.EvidenceSet(chunks=[compare_service.ScoredChunk(chunk_id="profile-p1", text="profile")])).retrieve("s1", "q")
    assert evidence.chunks[0].chunk_id == "profile-p1"


def test_compare_routes_present_in_openapi():
    from app.main import create_app

    paths = TestClient(create_app()).get("/openapi.json").json()["paths"]
    assert "/v1/spaces/{space_id}/compare" in paths
    assert "/v1/spaces/{space_id}/comparisons" in paths
    assert "/v1/comparisons/{report_id}" in paths


class _DegenerateThenGoodLLM:
    """First call returns a bare {} (observed with some local models), second succeeds."""
    def __init__(self, second):
        self.calls = []
        self.second = second
    async def chat(self, messages, model, temperature=0.0, json_format=False):
        self.calls.append((model, json_format))
        return '{}' if len(self.calls) == 1 else self.second
class _AlwaysDegenerateLLM:
    def __init__(self): self.calls = []
    async def chat(self, messages, model, temperature=0.0, json_format=False):
        self.calls.append((model, json_format)); return '{}'
class _Router:
    def model_for(self, tier): return f'model-{tier.value}'


async def test_compare_agent_retries_when_model_returns_empty_object():
    from app.agents.compare_agent import CompareAgent
    good = '{"dimensions":["problem"],"rows":[{"dimension":"problem","cells":{"P1":"a","P2":"b"}}],"commonalities":[],"contradictions":[]}'
    llm = _DegenerateThenGoodLLM(good)
    matrix = await CompareAgent(llm=llm, router=_Router()).synthesize(_profiles())
    assert [r.dimension for r in matrix.rows] == ['problem']
    assert len(llm.calls) == 2
    assert llm.calls[1][1] is False  # retry drops JSON mode


async def test_compare_agent_falls_back_to_deterministic_matrix():
    from app.agents.compare_agent import CompareAgent
    llm = _AlwaysDegenerateLLM()
    matrix = await CompareAgent(llm=llm, router=_Router()).synthesize(_profiles())
    assert len(llm.calls) == 2
    # Never returns an empty comparison: falls back to profile-derived rows.
    assert matrix.rows and 'problem' in matrix.dimensions


async def test_gap_agent_retries_then_returns_empty_without_raising():
    from app.agents.gap_agent import GapAgent
    from app.schemas.comparison import ComparisonMatrix
    llm = _AlwaysDegenerateLLM()
    gaps = await GapAgent(llm=llm, router=_Router()).identify_gaps(_profiles(), ComparisonMatrix())
    assert gaps == []
    assert len(llm.calls) == 2


def _profiles():
    return [SimpleNamespace(paper_id='pa', paper_title='Paper A', problem='pa problem', method='pa method', dataset='d', metrics='m', results='r', limitations='l', future_work='f'),
            SimpleNamespace(paper_id='pb', paper_title='Paper B', problem='pb problem', method='pb method', dataset='d', metrics='m', results='r', limitations='l', future_work='f')]


async def test_cache_returns_newest_report_for_same_paper_set(db):
    """A refreshed comparison must supersede an earlier report for the same papers."""
    from datetime import datetime, timedelta, timezone
    from app.services.compare_service import CompareService
    old = datetime.now(timezone.utc) - timedelta(hours=1)
    new = datetime.now(timezone.utc)
    async with db() as session:
        session.add(ResearchSpace(id='sp1', user_id="test-owner", name='s'))
        await session.flush()
        session.add(ComparisonReport(id='old', space_id='sp1', paper_ids=['a', 'b'], matrix={}, commonalities=[], contradictions=[], gaps=[], confidence=0.1, generated_at=old))
        session.add(ComparisonReport(id='new', space_id='sp1', paper_ids=['a', 'b'], matrix={'rows': [{'dimension': 'problem', 'cells': {}}]}, commonalities=[], contradictions=[], gaps=[], confidence=0.9, generated_at=new))
        await session.commit()
    cached = await CompareService(Settings())._get_cached('sp1', ['a', 'b'])
    assert cached is not None and cached.id == 'new'
