from app.core.config import Settings
from app.schemas.paper import RawPaperRecord
from app.schemas.search import SearchQuery
from app.sources.base import SourceAdapter
from app.sources import http_client as source_http
class CrossrefAdapter(SourceAdapter):
    name='crossref'
    def __init__(self,settings:Settings): self.settings=settings
    async def search(self,query:SearchQuery)->list[RawPaperRecord]:
        r=await source_http.get_source_client().get(
            'https://api.crossref.org/works',params={'query':query.query,'rows':query.limit},
            headers=source_http.source_headers(self.settings),
            timeout=source_http.source_timeout(self.settings),
        )
        r.raise_for_status()
        out=[]
        for i in r.json().get('message',{}).get('items',[]):
            title=(i.get('title') or [''])[0]
            authors=[' '.join(filter(None,[a.get('given'),a.get('family')])) for a in i.get('author',[])]
            parts=(i.get('published-print') or i.get('published-online') or {}).get('date-parts') or []
            year=parts[0][0] if parts and parts[0] else None
            out.append(RawPaperRecord(source=self.name,title=title,authors=authors,year=year,doi=i.get('DOI'),venue=(i.get('container-title') or [None])[0],citation_count=i.get('is-referenced-by-count') or 0,raw_payload=i))
        return out
