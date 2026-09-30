from fastapi import APIRouter, Depends
from app.api.v1 import auth,chat,compare,grounded,health,linkedin,notes,papers,search,spaces,verification
from app.core.auth import current_user
from app.core.ownership import require_owned_resources
api_router=APIRouter()
api_router.include_router(auth.router,prefix='/auth',tags=['auth'])
api_router.include_router(linkedin.router,prefix='/linkedin',tags=['linkedin'])
api_router.include_router(health.router,prefix='/admin',tags=['admin'],dependencies=[Depends(current_user)])
api_router.include_router(spaces.router,prefix='/spaces',tags=['spaces'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(search.router,tags=['search'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(papers.router,tags=['papers'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(chat.router,tags=['chat'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(compare.router,tags=['compare'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(grounded.router,tags=['grounded-compare'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(notes.router,tags=['notes'],dependencies=[Depends(require_owned_resources)])
api_router.include_router(verification.router,tags=['verification'],dependencies=[Depends(require_owned_resources)])
