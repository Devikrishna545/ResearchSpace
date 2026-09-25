from fastapi import APIRouter, Depends
from sqlalchemy import select
from app.core.auth import current_user
from app.core.config import Settings
from app.core.dependencies import SessionLocal, get_config
from app.models.openalex_consent import OpenAlexConsent
from app.models.user import User
from app.schemas.search import SearchQuery
from app.services.discovery_service import DiscoveryService
from app.sources.arxiv import ArxivAdapter
from app.sources.core import COREAdapter
from app.sources.crossref import CrossrefAdapter
from app.sources.openalex import OpenAlexAdapter
from app.sources.pubmed import PubMedAdapter
from app.sources.registry import SourceRegistry
from app.sources.semantic_scholar import SemanticScholarAdapter
from app.sources.taxonomy import serializable_tags
from app.sources.web_search import WebSearchAdapter

router = APIRouter()


def source_adapters(settings: Settings, include_web: bool = False, *, openalex_contact: str | None = None):
    adapters = [ArxivAdapter(settings), OpenAlexAdapter(settings, contact_email=openalex_contact), CrossrefAdapter(settings), PubMedAdapter(settings), SemanticScholarAdapter(settings)]
    if settings.core_api_key:
        adapters.append(COREAdapter(settings))
    if include_web:
        adapters.append(WebSearchAdapter(settings))
    return adapters


@router.get("/search/tags")
async def search_tags():
    return serializable_tags()


@router.post("/spaces/{space_id}/search")
async def search(space_id: str, body: SearchQuery, settings: Settings = Depends(get_config), user: User = Depends(current_user)):
    async with SessionLocal() as session:
        consent = await session.scalar(select(OpenAlexConsent).where(OpenAlexConsent.user_id == user.id))
    contact = consent.contact_email if consent and consent.state == "granted" else None
    return await DiscoveryService(SourceRegistry(
        source_adapters(settings, include_web=body.include_web, openalex_contact=contact),
        owner_id=user.id,
    )).discover(body)
