from app.schemas.paper import Paper,RawPaperRecord
from app.utils.identifiers import arxiv_id_from_doi,canonical_arxiv_id

class Normalizer:
    def normalize(self,records:list[RawPaperRecord])->list[Paper]:
        papers=[]
        for record in records:
            if not record.title:
                continue
            inferred=arxiv_id_from_doi(record.doi)
            explicit=canonical_arxiv_id(record.arxiv_id)
            if inferred and explicit and inferred!=explicit:
                raise ValueError("Paper metadata has conflicting arXiv identifiers for its DOI")
            data=record.model_dump(exclude={'url'})
            if inferred and not explicit:
                data['arxiv_id']=inferred
            papers.append(Paper(**data))
        return papers
