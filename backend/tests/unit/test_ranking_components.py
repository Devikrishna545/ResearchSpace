import pytest

from app.agents.ranking_agent import RankingAgent
from app.schemas.paper import Paper


async def test_recency_prefers_recent_work_on_equal_relevance():
    ranker = RankingAgent()
    ranker.reference_year = 2026
    old = Paper(title="Paper", year=2016)
    recent = Paper(title="Paper", year=2025)
    unknown = Paper(title="Paper")
    results = await ranker.rank([old, unknown, recent], "paper")
    assert [result.paper.year for result in results] == [2025, 2016, None]
    assert results[0].score - results[1].score == pytest.approx(0.054)
    assert "recency +0.054 (1y old)" in results[0].rank_explanation
    assert "recency +0.000 (10y old)" in results[1].rank_explanation
    assert "recency unavailable (year missing)" in results[2].rank_explanation
    assert ranker._recency_component(2028)[0] == pytest.approx(0.06)
