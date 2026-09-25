from app.schemas.verification import ClaimStatus,LoopAction,VerdictType
import re
BAD_FOR_ACCEPTANCE={ClaimStatus.UNSUPPORTED,ClaimStatus.CONTRADICTED,ClaimStatus.MISCITED}
class LoopPolicies:
    def __init__(self,max_iterations:int=3,wall_clock_cap_ms:int=20000,acceptance_threshold:float=0.90): self.max_iterations=max_iterations; self.wall_clock_cap_ms=wall_clock_cap_ms; self.acceptance_threshold=acceptance_threshold
    def prepare_verdict(self,verdict,draft=None,evidence=None):
        if draft is None: return verdict
        draft_claims=draft.claims or []
        if not draft_claims: return verdict
        findings=list(verdict.claims or [])
        by_id={f.claim_id:f for f in findings if f.claim_id}
        covered_by_id=all(c.claim_id in by_id for c in draft_claims)
        if covered_by_id:
            aligned=[by_id[c.claim_id] for c in draft_claims]
        elif len(findings)==len(draft_claims):
            aligned=[f.model_copy(update={'claim_id':c.claim_id,'claim_text':f.claim_text or c.text}) for f,c in zip(findings,draft_claims)]
        else:
            feedback=(verdict.global_feedback+' ' if verdict.global_feedback else '')+'Reviewer must address every claim in the draft before it can be accepted.'
            return verdict.model_copy(update={'verdict':VerdictType.REVISE,'global_feedback':feedback})
        evidence_ids={c.chunk_id for c in (evidence.chunks if evidence else [])}
        ordered_ids=[c.chunk_id for c in (evidence.chunks if evidence else [])]
        normalized=[]
        for finding,claim in zip(aligned,draft_claims):
            update={'claim_id':claim.claim_id,'claim_text':finding.claim_text or claim.text}
            if evidence is not None:
                resolved=[]; missing=[]
                for cid in claim.cited_chunk_ids:
                    rid=self._resolve_cited_id(cid,evidence_ids,ordered_ids)
                    if rid: resolved.append(rid)
                    else: missing.append(cid)
                if missing:
                    update.update({'status':ClaimStatus.MISCITED,'cited_chunk_ids':claim.cited_chunk_ids,'issue':'Claim cites chunks not present in the current evidence: '+', '.join(missing)})
                else:
                    # Repair sloppy citations (numeric markers, truncated ids) to canonical chunk ids.
                    claim.cited_chunk_ids=resolved
                    update['cited_chunk_ids']=resolved
            normalized.append(finding.model_copy(update=update))
        return verdict.model_copy(update={'claims':normalized})
    def _resolve_cited_id(self,cid:str,evidence_ids:set,ordered_ids:list)->str|None:
        cid=str(cid).strip()
        if cid in evidence_ids: return cid
        # Only repair recognizable citation shorthand, not arbitrary fabricated ids.
        m=re.fullmatch(r'(?:chunk|c)?[-_ ]?(\d+)',cid,re.I)
        if m:
            suffix=[e for e in evidence_ids if e.endswith('-'+m.group(1))]
            if len(suffix)==1: return suffix[0]
            n=int(m.group(1))
            if 1<=n<=len(ordered_ids): return ordered_ids[n-1]
        subs=[e for e in evidence_ids if cid and cid in e]
        if len(subs)==1: return subs[0]
        return None
    def is_acceptable(self,verdict,draft=None,evidence=None)->bool:
        verdict=self.prepare_verdict(verdict,draft,evidence)
        return verdict.overall_score>=self.acceptance_threshold and verdict.verdict==VerdictType.APPROVED and not any(c.status in BAD_FOR_ACCEPTANCE for c in verdict.claims)
    def decide(self,verdict,iteration:int,elapsed_ms:int,history,convergence=None,draft=None,evidence=None):
        verdict=self.prepare_verdict(verdict,draft,evidence)
        if self.is_acceptable(verdict): return LoopAction.ACCEPT
        if iteration>=self.max_iterations or elapsed_ms>=self.wall_clock_cap_ms or (convergence and convergence.has_stalled(history)): return LoopAction.FINALIZE_BEST_EFFORT
        statuses={c.status for c in verdict.claims}
        if verdict.verdict==VerdictType.EVIDENCE_GAP or ClaimStatus.UNSUPPORTED in statuses: return LoopAction.RE_RETRIEVE
        if verdict.verdict==VerdictType.REJECT: return LoopAction.ABSTAIN
        if statuses & {ClaimStatus.PARTIAL,ClaimStatus.MISCITED,ClaimStatus.CONTRADICTED} or verdict.verdict==VerdictType.REVISE: return LoopAction.REGENERATE
        return LoopAction.FINALIZE_BEST_EFFORT
