import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.config import Settings
from app.core.dependencies import get_config
from app.schemas.comparison import CompareRequest
from app.services.compare_service import CompareService

router = APIRouter()


@router.post("/spaces/{space_id}/compare")
async def compare(space_id: str, body: CompareRequest, refresh: bool | None = Query(default=None), settings: Settings = Depends(get_config)):
    try:
        return await CompareService(settings).compare(space_id, body.paper_ids, refresh=body.refresh if refresh is None else refresh)
    except TimeoutError:
        raise HTTPException(status_code=504, detail="comparison timed out; try fewer papers or refresh later") from None
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="comparison timed out; try fewer papers or refresh later") from None


@router.get("/spaces/{space_id}/comparisons")
async def list_comparisons(space_id: str, settings: Settings = Depends(get_config)):
    return await CompareService(settings).list_reports(space_id)


@router.get("/comparisons/{report_id}")
async def get_comparison(report_id: str, settings: Settings = Depends(get_config)):
    return await CompareService(settings).get_report(report_id)
