from pydantic import BaseModel
from fastapi import APIRouter,Depends,HTTPException
from sqlalchemy import select
from app.core.config import Settings
from app.core.dependencies import SessionLocal,get_config
from app.models.research_space import ResearchSpace
from app.services.chat_service import QAOrchestrator
router=APIRouter()
class ChatRequest(BaseModel): question:str
@router.post('/spaces/{space_id}/chat')
async def chat(space_id:str,body:ChatRequest,settings:Settings=Depends(get_config)):
    async with SessionLocal() as session:
        if not await session.scalar(select(ResearchSpace.id).where(ResearchSpace.id==space_id).limit(1)):
            raise HTTPException(status_code=404,detail='space not found')
    return await QAOrchestrator(settings).answer(space_id,body.question)
