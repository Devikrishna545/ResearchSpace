"""Compatibility facade over the process-wide SearchIndex.

New code should use ``app.platform.retrieval.search_index.get_search_index()``.
These names remain for existing tests and callers and forward to the same index.
"""
from app.modules.chat.schemas.chat import ScoredChunk
from app.platform.retrieval.search_index import get_search_index

_index = get_search_index()
vector_store = _index.vector_store
chunks_by_space = _index.chunks_by_space


def register_chunks(space_id: str, chunks: list[ScoredChunk]) -> None:
    _index.register(space_id, chunks)


def get_chunks(space_id: str) -> list[ScoredChunk]:
    return _index.chunks_by_space.get(space_id, [])


def clear() -> None:
    _index.reset()


def remove_paper_from_space(space_id: str, paper_id: str) -> None:
    _index.drop_paper(space_id, paper_id)


async def rehydrate_from_db() -> None:
    await _index.load()
