import json,re
from app.core.exceptions import VerdictParseError
from app.schemas.verification import ReviewVerdict
class VerdictParser:
    def parse(self,text:str)->ReviewVerdict:
        candidates=[text.strip()]
        m=re.search(r'```(?:json)?\s*(.*?)```',text,re.S)
        if m: candidates.append(m.group(1).strip())
        obj=self._extract_object(text)
        if obj: candidates.append(obj)
        errors=[]
        for c in candidates:
            try: return ReviewVerdict.model_validate(self._normalize(json.loads(self._repair(c))))
            except Exception as exc: errors.append(str(exc))
        raise VerdictParseError('Could not parse reviewer verdict: '+('; '.join(errors[-2:])))
    def _normalize(self,obj):
        # Tolerate lowercase enum values and missing fields from smaller local models.
        if isinstance(obj,dict):
            if isinstance(obj.get('verdict'),str):
                v=obj['verdict'].upper().replace(' ','_')
                if v not in {'APPROVED','REVISE','EVIDENCE_GAP','REJECT'}:
                    # Models sometimes echo the "A | B" schema example; take the first valid token.
                    for tok in ('APPROVED','REVISE','EVIDENCE_GAP','REJECT'):
                        if tok in v: v=tok; break
                obj['verdict']=v
            if 'overall_score' in obj:
                try: obj['overall_score']=max(0.0,min(1.0,float(obj['overall_score'])))
                except (TypeError,ValueError): obj['overall_score']=0.0
            approved=obj.get('verdict')=='APPROVED'
            claims=[]
            for i,cl in enumerate(obj.get('claims') or []):
                if isinstance(cl,str):
                    # Some local models emit claims as bare strings; coerce conservatively.
                    claims.append({'claim_id':f'c{i+1}','claim_text':cl,'status':'SUPPORTED' if approved else 'PARTIAL'})
                elif isinstance(cl,dict):
                    if isinstance(cl.get('status'),str): cl['status']=cl['status'].upper()
                    cl.setdefault('claim_id',f'c{i+1}')
                    claims.append(cl)
            obj['claims']=claims
        return obj
    def _extract_object(self,text):
        s=text.find('{'); e=text.rfind('}'); return text[s:e+1] if s!=-1 and e>s else None
    def _repair(self,text): return re.sub(r',\s*([}\]])',r'\1',text.strip())
