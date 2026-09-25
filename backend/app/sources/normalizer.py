from app.schemas.paper import Paper,RawPaperRecord
class Normalizer:
    def normalize(self,records:list[RawPaperRecord])->list[Paper]: return [Paper(**r.model_dump(exclude={'url'})) for r in records if r.title]
