"""Search index for a research space: dense (vector) and sparse (keyword) retrieval.

Every caller depends on ``SearchIndex`` only, so the storage behind it can change
without touching ingestion, chat or space code:

* ``InMemorySearchIndex`` - original behaviour: vectors held in RAM and rebuilt
  from the ``chunks`` table at startup. Kept as the reference implementation.
* A persistent SQLite implementation (desktop) and a pgvector implementation
  (server) must pass the same contract tests in
  ``tests/unit/platform/retrieval/test_search_index_contract.py``.
"""
from abc import ABC, abstractmethod
from functools import lru_cache

from app.db.session import SessionLocal
from app.modules.chat.schemas.chat import ScoredChunk
from app.platform.retrieval.sparse_search import SparseSearch
from app.platform.retrieval.vectorstore.client import InMemoryVectorStore


class SearchIndex(ABC):
    """Per-space retrieval store. Chunk ids are unique within a space."""

    @abstractmethod
    async def add(self, space_id: str, chunks: list[ScoredChunk], vectors: list[list[float]]) -> None:
        """Insert chunks, replacing any chunk with the same id in this space."""

    @abstractmethod
    async def remove_paper(self, space_id: str, paper_id: str) -> None:
        """Remove one paper's chunks from one space; other spaces are unaffected."""

    @abstractmethod
    async def remove_space(self, space_id: str) -> None:
        """Remove every chunk of a space."""

    @abstractmethod
    async def chunks(self, space_id: str) -> list[ScoredChunk]:
        """All chunks of a space, in insertion order."""

    @abstractmethod
    async def dense_search(self, space_id: str, vector: list[float], k: int = 50) -> list[ScoredChunk]:
        """Nearest chunks by cosine similarity, best first, scored."""

    @abstractmethod
    async def sparse_search(self, space_id: str, query: str, k: int = 50) -> list[ScoredChunk]:
        """Keyword matches, best first, scored; chunks without a matching term are excluded."""

    @abstractmethod
    async def load(self) -> None:
        """Prepare the index after application startup or account bootstrap."""

    @abstractmethod
    async def clear(self) -> None:
        """Drop all indexed data (tests and maintenance only)."""

    # Adapters with the shapes HybridRetriever expects.
    def dense(self) -> "DenseAdapter":
        return DenseAdapter(self)

    async def sparse(self, space_id: str) -> "SparseAdapter":
        return SparseAdapter(self, space_id, await self.chunks(space_id))


class DenseAdapter:
    def __init__(self, index: SearchIndex):
        self.index = index

    async def search(self, space_id: str, vector: list[float], k: int = 50) -> list[ScoredChunk]:
        return await self.index.dense_search(space_id, vector, k)


class SparseAdapter:
    def __init__(self, index: SearchIndex, space_id: str, chunks: list[ScoredChunk]):
        self.index = index
        self.space_id = space_id
        self.chunks = chunks

    async def search(self, query: str, space_id: str | None = None, k: int = 50) -> list[ScoredChunk]:
        return await self.index.sparse_search(space_id or self.space_id, query, k)


class InMemorySearchIndex(SearchIndex):
    def __init__(self):
        self.vector_store = InMemoryVectorStore()
        self.chunks_by_space: dict[str, list[ScoredChunk]] = {}

    async def add(self, space_id, chunks, vectors):
        if len(chunks) != len(vectors):
            raise ValueError("chunk/vector count mismatch")
        await self.vector_store.upsert(space_id, chunks, vectors)
        self.register(space_id, chunks)

    def register(self, space_id: str, chunks: list[ScoredChunk]) -> None:
        by_id = {c.chunk_id: c for c in self.chunks_by_space.get(space_id, [])}
        for chunk in chunks:
            by_id[chunk.chunk_id] = chunk
        self.chunks_by_space[space_id] = list(by_id.values())

    async def remove_paper(self, space_id, paper_id):
        self.drop_paper(space_id, paper_id)

    def drop_paper(self, space_id: str, paper_id: str) -> None:
        if space_id in self.chunks_by_space:
            self.chunks_by_space[space_id] = [c for c in self.chunks_by_space[space_id] if c.paper_id != paper_id]
        data = self.vector_store._data
        if space_id in data:
            data[space_id] = {cid: item for cid, item in data[space_id].items() if item[0].paper_id != paper_id}

    async def remove_space(self, space_id):
        self.chunks_by_space.pop(space_id, None)
        self.vector_store._data.pop(space_id, None)

    async def chunks(self, space_id):
        return list(self.chunks_by_space.get(space_id, []))

    async def dense_search(self, space_id, vector, k=50):
        return await self.vector_store.search(space_id, vector, k)

    async def sparse_search(self, space_id, query, k=50):
        return await SparseSearch(self.chunks_by_space.get(space_id, [])).search(query, space_id, k)

    async def load(self):
        """Rebuild RAM state from persisted chunk rows of owner-consistent pins."""
        from sqlalchemy import select
        from app.modules.papers.orm.chunk import Chunk
        from app.modules.papers.orm.paper import Paper
        from app.modules.spaces.orm.pin import Pin
        from app.modules.spaces.orm.research_space import ResearchSpace

        self.reset()
        async with SessionLocal() as session:
            rows = (
                await session.execute(
                    select(Pin.space_id, Paper.title, Chunk)
                    .join(Paper, Paper.id == Pin.paper_id)
                    .join(ResearchSpace, ResearchSpace.id == Pin.space_id)
                    .join(Chunk, Chunk.paper_id == Paper.id)
                    .where(Chunk.embedding_json.is_not(None), ResearchSpace.user_id.is_not(None), ResearchSpace.user_id == Paper.owner_id)
                    .order_by(Pin.space_id, Chunk.paper_id, Chunk.ordinal)
                )
            ).all()
        by_space: dict[str, tuple[list[ScoredChunk], list[list[float]]]] = {}
        for space_id, title, chunk in rows:
            scored = ScoredChunk(chunk_id=chunk.id, paper_id=chunk.paper_id, text=chunk.text, section=chunk.section,
                                 page=chunk.page, source=title, metadata={"ordinal": chunk.ordinal})
            chunks, vectors = by_space.setdefault(space_id, ([], []))
            chunks.append(scored)
            vectors.append(chunk.embedding_json)
        for space_id, (chunks, vectors) in by_space.items():
            await self.add(space_id, chunks, vectors)

    async def clear(self):
        self.reset()

    def reset(self) -> None:
        self.vector_store._data.clear()
        self.chunks_by_space.clear()


@lru_cache(maxsize=1)
def get_search_index() -> SearchIndex:
    """The process-wide index. The backend becomes a setting when a second implementation lands."""
    return InMemorySearchIndex()
