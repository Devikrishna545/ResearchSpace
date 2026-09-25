from fastapi import APIRouter,HTTPException,Query
from sqlalchemy import select
from app.core.dependencies import SessionLocal
from app.models.chunk import Chunk
from app.models.pin import Pin
from app.models.paper import Paper
from app.models.research_space import ResearchSpace
from app.schemas.paper import RawPaperRecord
from app.schemas.web_capture import WebCaptureRequest
from app.services.paper_service import PaperService
router=APIRouter(); _service=PaperService()
@router.post('/spaces/{space_id}/papers')
async def pin_paper(space_id:str,body:RawPaperRecord):
    async with SessionLocal() as session:
        if not await session.scalar(select(ResearchSpace.id).where(ResearchSpace.id==space_id).limit(1)):
            raise HTTPException(status_code=404,detail='space not found')
    return await _service.pin_and_ingest(space_id,body)
@router.post('/spaces/{space_id}/web-captures')
async def capture_web(space_id:str,body:WebCaptureRequest):
    async with SessionLocal() as session:
        if not await session.scalar(select(ResearchSpace.id).where(ResearchSpace.id==space_id).limit(1)):
            raise HTTPException(status_code=404,detail='space not found')
    try:
        return await _service.capture_web(space_id, body.url, body.title, body.content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
@router.get('/papers/{paper_id}')
async def get_paper(paper_id:str):
    paper = await _service.get(paper_id)
    if paper is None:
        raise HTTPException(status_code=404,detail='paper not found')
    return paper
@router.get('/papers/{paper_id}/content')
async def paper_content(paper_id:str,space_id:str|None=None,limit:int=Query(200,ge=1,le=500)):
    """Return reader content, capped to 200 chunks by default (500 max)."""
    async with SessionLocal() as session:
        paper=await session.get(Paper,paper_id)
        if not paper:
            raise HTTPException(status_code=404,detail='paper not found')
        if space_id is not None:
            pin=await session.scalar(select(Pin.id).where(Pin.space_id==space_id,Pin.paper_id==paper_id).limit(1))
            if not pin:
                raise HTTPException(status_code=404,detail='paper not pinned to space')
        rows=(await session.execute(select(Chunk).where(Chunk.paper_id==paper_id).order_by(Chunk.ordinal).limit(limit))).scalars().all()
    raw=paper.raw_payload or {}
    return {
        'paper': {
            'id': paper.id,
            'title': paper.title,
            'authors': paper.authors or [],
            'year': paper.year,
            'venue': paper.venue,
            'doi': paper.doi,
            'arxiv_id': paper.arxiv_id,
            'source': paper.source,
            'url': raw.get('url') or raw.get('landing_url') or raw.get('source_url'),
            'pdf_url': paper.pdf_url,
            'ingest_status': paper.ingest_status,
        },
        'chunks': [{'chunk_id': row.id, 'ordinal': row.ordinal, 'section': row.section, 'page': row.page, 'text': row.text} for row in rows],
    }
@router.get('/papers/{paper_id}/status')
async def paper_status(paper_id:str):
    async with SessionLocal() as session:
        status=await session.scalar(select(Paper.ingest_status).where(Paper.id==paper_id).limit(1))
    if status is None:
        raise HTTPException(status_code=404,detail='paper not found')
    return {'paper_id':paper_id,'status':status}
@router.delete('/spaces/{space_id}/papers/{paper_id}')
async def unpin(space_id:str,paper_id:str):
    async with SessionLocal() as session:
        pin=await session.scalar(select(Pin.id).where(Pin.space_id==space_id,Pin.paper_id==paper_id).limit(1))
        if not pin:
            raise HTTPException(status_code=404,detail='pin not found')
    return await _service.unpin(space_id,paper_id)
