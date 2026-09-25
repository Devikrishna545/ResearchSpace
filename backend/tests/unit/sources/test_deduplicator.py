from app.schemas.paper import Paper
from app.sources.deduplicator import Deduplicator

def test_deduplicates_by_doi_and_merges_fields():
    papers=[Paper(title='A',doi='10.1/X',authors=['Ada Lovelace'],citation_count=1),Paper(title='A better',doi='10.1/x',authors=['Ada Lovelace','Grace Hopper'],abstract='abs',citation_count=10)]
    out=Deduplicator().merge(papers)
    assert len(out)==1
    assert out[0].abstract=='abs'
    assert out[0].citation_count==10

def test_deduplicates_fuzzy_title_author_year():
    papers=[Paper(title='Neural Retrieval for Science',authors=['Jane Doe'],year=2024),Paper(title='Neural retrieval for sciences',authors=['Jane Doe'],year=2024)]
    assert len(Deduplicator().merge(papers))==1


def test_deduplicator_merges_variants_and_stays_fast():
    """Regression: fuzzy dedup was O(n^2) with per-comparison normalization (~2.4s for 90 records)."""
    import time
    from app.sources.deduplicator import Deduplicator
    from app.schemas.paper import Paper

    base = [Paper(title=f"Unique study number {i} about retrieval systems", authors=[f"Alpha Sur{i}"], year=2020 + (i % 5), source="a", raw_payload={}) for i in range(60)]
    dupes = [Paper(title=p.title, authors=p.authors, year=p.year, source="b", raw_payload={}) for p in base[:20]]
    start = time.perf_counter()
    merged = Deduplicator().merge(base + dupes)
    elapsed = time.perf_counter() - start
    assert len(merged) == 60
    assert elapsed < 0.5


def test_deduplicator_matches_on_identifiers_across_sources():
    from app.sources.deduplicator import Deduplicator
    from app.schemas.paper import Paper

    a = Paper(title="A paper", doi="10.1000/XYZ", authors=["One Author"], year=2024, source="openalex", raw_payload={})
    b = Paper(title="Completely different rendering of the title", doi="https://doi.org/10.1000/xyz", authors=["Two Author"], year=2024, source="crossref", raw_payload={})
    c = Paper(title="Another", arxiv_id="arXiv:2401.00001", authors=["Three"], year=2024, source="arxiv", raw_payload={})
    d = Paper(title="Another again", arxiv_id="2401.00001", authors=["Four"], year=2024, source="s2", raw_payload={})
    merged = Deduplicator().merge([a, b, c, d])
    assert len(merged) == 2


def test_deduplicator_keeps_distinct_papers_with_similar_titles():
    from app.sources.deduplicator import Deduplicator
    from app.schemas.paper import Paper

    a = Paper(title="Retrieval augmented generation for code", authors=["X Smith"], year=2023, source="a", raw_payload={})
    b = Paper(title="Retrieval augmented generation for music", authors=["Y Jones"], year=2024, source="b", raw_payload={})
    assert len(Deduplicator().merge([a, b])) == 2
