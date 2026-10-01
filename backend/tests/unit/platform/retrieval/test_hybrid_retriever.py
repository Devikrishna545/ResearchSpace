

def test_context_builder_bounds_prompt_size():
    """Regression: oversized evidence overflowed num_ctx and produced empty drafts."""
    from app.platform.retrieval.context_builder import ContextBuilder
    from app.modules.chat.schemas.chat import ScoredChunk
    chunks = [ScoredChunk(chunk_id=f'c{i}', text=' '.join(['word'] * 500)) for i in range(20)]
    ev = ContextBuilder().pack(chunks, 'q')
    assert len(ev.chunks) <= 8
    assert sum(len(c.text.split()) for c in ev.chunks) <= 1800 + 500


def test_context_builder_always_keeps_at_least_one_chunk():
    from app.platform.retrieval.context_builder import ContextBuilder
    from app.modules.chat.schemas.chat import ScoredChunk
    huge = ScoredChunk(chunk_id='big', text=' '.join(['word'] * 9000))
    ev = ContextBuilder().pack([huge], 'q')
    assert [c.chunk_id for c in ev.chunks] == ['big']
