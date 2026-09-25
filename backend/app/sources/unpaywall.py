from app.sources.base import SourceAdapter
class UnpaywallAdapter(SourceAdapter):
    name='unpaywall'
    async def search(self,query): return []
