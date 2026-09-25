import re

_DOI_PREFIX_RE = re.compile(r"^(?:https?://(?:dx\.)?doi\.org/|doi:)\s*", re.IGNORECASE)
_ARXIV_VERSION_RE = re.compile(r"v\d+$", re.IGNORECASE)

def canonical_doi(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = _DOI_PREFIX_RE.sub("", value.strip()).strip()
    return cleaned.lower() or None

def canonical_arxiv_id(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    if cleaned.lower().startswith("arxiv:"):
        cleaned = cleaned[6:].strip()
    if "/abs/" in cleaned or "/pdf/" in cleaned:
        cleaned = cleaned.rstrip("/ ").rsplit("/", 1)[-1]
    if cleaned.endswith(".pdf"):
        cleaned = cleaned[:-4]
    # Store arXiv identifiers without version suffixes so v1/v2 records dedupe.
    cleaned = _ARXIV_VERSION_RE.sub("", cleaned).strip()
    return cleaned.lower() or None

# Backwards-compatible alias used by older callers/tests.
def clean_doi(value: str | None) -> str | None:
    return canonical_doi(value)
