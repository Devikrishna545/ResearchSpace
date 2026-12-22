"""Contract tests for SearchIndex implementations.

Every implementation in IMPLEMENTATIONS must pass the same behaviour checks, so
the storage can be swapped (in-memory, SQLite, pgvector) without changing results
that callers rely on. Add a new implementation by adding its factory below.
"""
import pytest

from app.modules.chat.schemas.chat import ScoredChunk
from app.platform.retrieval.search_index import InMemorySearchIndex, SearchIndex


async def in_memory() -> SearchIndex:
    return InMemorySearchIndex()


IMPLEMENTATIONS = [pytest.param(in_memory, id="in-memory")]


def chunk(cid: str, paper: str, text: str, title: str = "A paper") -> ScoredChunk:
    return ScoredChunk(chunk_id=cid, paper_id=paper, text=text, source=title, metadata={"ordinal": 0})


@pytest.fixture(params=IMPLEMENTATIONS)
async def index(request):
    idx = await request.param()
    yield idx
    await idx.clear()


async def test_empty_space_returns_nothing(index):
    assert await index.chunks("s1") == []
    assert await index.dense_search("s1", [1.0, 0.0]) == []
    assert await index.sparse_search("s1", "anything") == []


async def test_add_keeps_insertion_order(index):
    await index.add("s1", [chunk("a", "p1", "first"), chunk("b", "p1", "second")], [[1, 0], [0, 1]])
    assert [c.chunk_id for c in await index.chunks("s1")] == ["a", "b"]


async def test_re_adding_a_chunk_replaces_it_without_duplicates(index):
    await index.add("s1", [chunk("a", "p1", "old text")], [[1, 0]])
    await index.add("s1", [chunk("a", "p1", "new text")], [[0, 1]])
    chunks = await index.chunks("s1")
    assert [(c.chunk_id, c.text) for c in chunks] == [("a", "new text")]
    assert (await index.dense_search("s1", [0, 1], k=1))[0].chunk_id == "a"


async def test_mismatched_vectors_are_rejected(index):
    with pytest.raises(ValueError):
        await index.add("s1", [chunk("a", "p1", "text")], [])


async def test_dense_search_ranks_by_cosine_and_scores(index):
    await index.add("s1", [chunk("near", "p1", "x"), chunk("far", "p2", "y")], [[1.0, 0.1], [0.0, 1.0]])
    hits = await index.dense_search("s1", [1.0, 0.0], k=2)
    assert [h.chunk_id for h in hits] == ["near", "far"]
    assert hits[0].score > hits[1].score


async def test_dense_search_respects_k(index):
    await index.add("s1", [chunk(f"c{i}", "p1", "x") for i in range(5)], [[1.0, float(i)] for i in range(5)])
    assert len(await index.dense_search("s1", [1.0, 0.0], k=3)) == 3


async def test_sparse_search_matches_keywords_and_excludes_non_matches(index):
    await index.add("s1", [chunk("t", "p1", "transformers use attention"), chunk("c", "p2", "convolution kernels")], [[1, 0], [0, 1]])
    hits = await index.sparse_search("s1", "attention")
    assert [h.chunk_id for h in hits] == ["t"]
    assert hits[0].score > 0
    assert await index.sparse_search("s1", "quantum") == []


async def test_spaces_are_isolated(index):
    await index.add("s1", [chunk("a", "p1", "private attention notes")], [[1, 0]])
    await index.add("s2", [chunk("b", "p9", "other attention text")], [[1, 0]])
    assert [c.chunk_id for c in await index.dense_search("s2", [1, 0])] == ["b"]
    assert [c.chunk_id for c in await index.sparse_search("s2", "attention")] == ["b"]
    assert [c.chunk_id for c in await index.chunks("s1")] == ["a"]


async def test_remove_paper_only_affects_that_paper_in_that_space(index):
    await index.add("s1", [chunk("a", "p1", "alpha"), chunk("b", "p2", "beta")], [[1, 0], [0, 1]])
    await index.add("s2", [chunk("a2", "p1", "alpha")], [[1, 0]])
    await index.remove_paper("s1", "p1")
    assert [c.chunk_id for c in await index.chunks("s1")] == ["b"]
    assert [h.chunk_id for h in await index.dense_search("s1", [1, 0])] == ["b"]
    assert await index.sparse_search("s1", "alpha") == []
    assert [c.chunk_id for c in await index.chunks("s2")] == ["a2"]


async def test_remove_space_removes_everything_in_it(index):
    await index.add("s1", [chunk("a", "p1", "alpha")], [[1, 0]])
    await index.add("s2", [chunk("b", "p2", "beta")], [[1, 0]])
    await index.remove_space("s1")
    assert await index.chunks("s1") == []
    assert await index.dense_search("s1", [1, 0]) == []
    assert [c.chunk_id for c in await index.chunks("s2")] == ["b"]


async def test_results_carry_citation_metadata(index):
    item = ScoredChunk(chunk_id="a", paper_id="p1", text="attention", section="Method", page=4, source="Title", metadata={"ordinal": 7})
    await index.add("s1", [item], [[1, 0]])
    for hit in (await index.dense_search("s1", [1, 0]))[:1] + (await index.sparse_search("s1", "attention"))[:1]:
        assert (hit.paper_id, hit.section, hit.page, hit.source, hit.metadata.get("ordinal")) == ("p1", "Method", 4, "Title", 7)


async def test_retriever_adapters_expose_chunks_and_search(index):
    await index.add("s1", [chunk("a", "p1", "attention")], [[1, 0]])
    sparse = await index.sparse("s1")
    assert [c.chunk_id for c in sparse.chunks] == ["a"]
    assert [h.chunk_id for h in await sparse.search("attention", "s1", 5)] == ["a"]
    assert [h.chunk_id for h in await index.dense().search("s1", [1, 0], 5)] == ["a"]
