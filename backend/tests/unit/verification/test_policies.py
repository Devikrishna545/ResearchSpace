from app.schemas.chat import Claim,Draft,EvidenceSet,ScoredChunk
from app.schemas.verification import ClaimFinding,ClaimStatus,ReviewVerdict,VerdictType,LoopAction
from app.verification.convergence import Convergence
from app.verification.policies import LoopPolicies

def verdict(score,status=ClaimStatus.SUPPORTED,kind=VerdictType.APPROVED): return ReviewVerdict(verdict=kind,overall_score=score,claims=[ClaimFinding(claim_id='c1',status=status)])
def test_acceptance_requires_threshold_and_no_bad_claims():
    p=LoopPolicies(3,20000,0.9)
    assert p.decide(verdict(0.95),1,1,[verdict(0.95)],Convergence())==LoopAction.ACCEPT
    assert p.decide(verdict(0.95,ClaimStatus.UNSUPPORTED),1,1,[verdict(0.95,ClaimStatus.UNSUPPORTED)],Convergence())==LoopAction.RE_RETRIEVE
def test_acceptance_requires_reviewer_claim_coverage():
    p=LoopPolicies(3,20000,0.9)
    draft=Draft(text='a b',claims=[Claim(claim_id='c1',text='a',cited_chunk_ids=['e1']),Claim(claim_id='c2',text='b',cited_chunk_ids=['e1'])])
    evidence=EvidenceSet(chunks=[ScoredChunk(chunk_id='e1',text='evidence')])
    empty=ReviewVerdict(verdict=VerdictType.APPROVED,overall_score=0.95,claims=[])
    omitted=ReviewVerdict(verdict=VerdictType.APPROVED,overall_score=0.95,claims=[ClaimFinding(claim_id='c1',status=ClaimStatus.SUPPORTED)])
    assert p.decide(empty,1,1,[],Convergence(),draft,evidence)==LoopAction.REGENERATE
    assert p.decide(omitted,1,1,[],Convergence(),draft,evidence)==LoopAction.REGENERATE
def test_unknown_cited_chunk_is_deterministically_miscited():
    p=LoopPolicies(3,20000,0.9)
    draft=Draft(text='a',claims=[Claim(claim_id='c1',text='a',cited_chunk_ids=['missing'])])
    evidence=EvidenceSet(chunks=[ScoredChunk(chunk_id='e1',text='evidence')])
    approved=ReviewVerdict(verdict=VerdictType.APPROVED,overall_score=0.95,claims=[ClaimFinding(claim_id='c1',status=ClaimStatus.SUPPORTED)])
    prepared=p.prepare_verdict(approved,draft,evidence)
    assert prepared.claims[0].status==ClaimStatus.MISCITED
    assert p.decide(approved,1,1,[],Convergence(),draft,evidence)==LoopAction.REGENERATE
def test_routing_rules_and_budget():
    p=LoopPolicies(3,20000,0.9)
    assert p.decide(verdict(0.6,ClaimStatus.PARTIAL,VerdictType.REVISE),1,1,[],Convergence())==LoopAction.REGENERATE
    assert p.decide(verdict(0.6,ClaimStatus.UNSUPPORTED,VerdictType.EVIDENCE_GAP),1,1,[],Convergence())==LoopAction.RE_RETRIEVE
    assert p.decide(verdict(0.6,ClaimStatus.CONTRADICTED,VerdictType.REVISE),3,1,[],Convergence())==LoopAction.FINALIZE_BEST_EFFORT
def test_oscillation_stops():
    h=[verdict(0.50,ClaimStatus.PARTIAL,VerdictType.REVISE),verdict(0.52,ClaimStatus.PARTIAL,VerdictType.REVISE),verdict(0.53,ClaimStatus.PARTIAL,VerdictType.REVISE)]
    assert Convergence().has_stalled(h)
    assert LoopPolicies(max_iterations=5).decide(h[-1],3,1,h,Convergence())==LoopAction.FINALIZE_BEST_EFFORT
