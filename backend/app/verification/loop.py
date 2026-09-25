import asyncio
from time import perf_counter
from uuid import uuid4

from app.core.exceptions import LLMUnavailableError, VerdictParseError
from app.schemas.chat import AnsweredTurn, CitationDTO
from app.schemas.verification import ClaimStatus, LoopAction, LoopTrace, ReviewVerdict, VerdictType
from app.verification.scoring import groundedness_score
from app.verification.trail import VerificationTrail


class VerificationLoopDriver:
    """Plain async loop driver. TODO: slot into LangGraph/Celery later."""

    def __init__(self, retriever, answer_agent, reviewer_agent, controller, trail=None):
        self.retriever = retriever
        self.answer_agent = answer_agent
        self.reviewer_agent = reviewer_agent
        self.controller = controller
        self.trail = trail or VerificationTrail()

    async def run(self, space_id: str, question: str, turn_id: str | None = None, extra_queries: list[str] | None = None):
        turn_id = turn_id or str(uuid4())
        start = perf_counter()
        traces = []
        history = []
        best_draft = None
        best_verdict = None
        best_evidence = None
        evidence = None
        extra = list(extra_queries or [])
        try:
            async with asyncio.timeout(self._remaining_seconds(start)):
                evidence = await self.retriever.retrieve(space_id, question, extra_queries=extra_queries)
        except (TimeoutError, LLMUnavailableError) as exc:
            verdict = self._synthetic_verdict(f'Initial retrieval failed or timed out: {exc}', 0.0)
            traces.append(LoopTrace(iteration=0, draft_text='', verdict=verdict, action_taken=LoopAction.ABSTAIN, latency_ms=int((perf_counter() - start) * 1000)))
            await self.trail.persist(turn_id, traces)
            return self._with_traces(self._abstain(turn_id, evidence, verdict, 0, 'Low confidence: the model was unavailable before an answer could be verified.'), traces)

        while True:
            try:
                async with asyncio.timeout(self._remaining_seconds(start)):
                    iteration = len(history) + 1
                    it = perf_counter()
                    draft = await self.answer_agent.generate(question, evidence, history)
                    try:
                        verdict = await self.reviewer_agent.review(question, evidence, draft, iteration=iteration)
                    except VerdictParseError:
                        verdict = ReviewVerdict(verdict=VerdictType.REVISE, overall_score=0.0, global_feedback='Reviewer output was unparseable. Rewrite the answer as short factual sentences, each citing evidence chunk ids in [brackets].')
                    verdict = self.controller.prepare_verdict(verdict, draft, evidence)
                    history.append(verdict)
                    if best_verdict is None or verdict.overall_score > best_verdict.overall_score:
                        # Keep the evidence that produced this draft: citations must be
                        # validated against it, not against a later re-retrieved set.
                        best_draft, best_verdict, best_evidence = draft, verdict, evidence
                    action = self.controller.decide(verdict, iteration, int((perf_counter() - start) * 1000), history, draft, evidence)
                    traces.append(LoopTrace(iteration=iteration, draft_text=draft.text, verdict=verdict, action_taken=action, latency_ms=int((perf_counter() - it) * 1000)))
                    if action == LoopAction.ACCEPT:
                        await self.trail.persist(turn_id, traces)
                        return self._with_traces(self._answered(turn_id, draft, verdict, evidence, len(history), True), traces)
                    if action == LoopAction.ABSTAIN or (action == LoopAction.FINALIZE_BEST_EFFORT and verdict.verdict == VerdictType.REJECT):
                        await self.trail.persist(turn_id, traces)
                        return self._with_traces(self._abstain(turn_id, best_evidence or evidence, best_verdict or verdict, len(history)), traces)
                    if action == LoopAction.FINALIZE_BEST_EFFORT:
                        await self.trail.persist(turn_id, traces)
                        return self._with_traces(self._finalize_best_effort(turn_id, best_draft or draft, best_verdict or verdict, best_evidence if best_draft else evidence, len(history)), traces)
                    if action == LoopAction.RE_RETRIEVE:
                        extra.extend(verdict.missing_evidence_queries or [question])
                        evidence = await self.retriever.retrieve(space_id, question, extra_queries=extra)
            except (TimeoutError, LLMUnavailableError) as exc:
                verdict = self._synthetic_verdict(f'Model unavailable or wall-clock budget exhausted: {exc}', 0.0)
                traces.append(LoopTrace(iteration=len(history) + 1, draft_text=best_draft.text if best_draft else '', verdict=verdict, action_taken=LoopAction.FINALIZE_BEST_EFFORT if best_draft else LoopAction.ABSTAIN, latency_ms=int((perf_counter() - start) * 1000)))
                await self.trail.persist(turn_id, traces)
                if best_draft:
                    result = self._finalize_best_effort(turn_id, best_draft, best_verdict or verdict, best_evidence or evidence, len(history))
                    result.low_confidence_warning = 'Low confidence: the model was unavailable or timed out; returning the best verified draft so far.'
                    return self._with_traces(result, traces)
                return self._with_traces(self._abstain(turn_id, evidence, verdict, len(history), 'Low confidence: the model was unavailable before an answer could be verified.'), traces)

    def _remaining_seconds(self, start):
        remaining_ms = self.controller.policies.wall_clock_cap_ms - int((perf_counter() - start) * 1000)
        return max(0.001, remaining_ms / 1000)

    def _synthetic_verdict(self, message, score):
        return ReviewVerdict(verdict=VerdictType.REVISE, overall_score=score, global_feedback=message)

    def _with_traces(self, result, traces):
        result.verification_traces = list(traces)
        return result

    def _answered(self, turn_id, draft, verdict, evidence, iterations, verified, claims=None, answer=None):
        claims = claims if claims is not None else draft.claims
        evidence_by_id = {c.chunk_id: c for c in (evidence.chunks if evidence else [])}
        seen = []
        citations = []
        for claim in claims:
            for cid in claim.cited_chunk_ids:
                chunk = evidence_by_id.get(cid)
                if chunk and cid not in seen:
                    seen.append(cid)
                    citations.append(CitationDTO(marker=len(seen), paper_id=chunk.paper_id, chunk_id=cid, page=chunk.page, section=chunk.section, quote=chunk.text[:200]))
        return AnsweredTurn(turn_id=turn_id, answer=answer if answer is not None else draft.text, citations=citations, confidence=groundedness_score(verdict), iterations=iterations, verified=verified, low_confidence_warning=None if verified else 'Low confidence: verification did not approve this answer; unsupported claims may be flagged or omitted.', verification_url=f'/v1/turns/{turn_id}/verification')

    def _finalize_best_effort(self, turn_id, draft, verdict, evidence, iterations):
        findings = {f.claim_id: f for f in verdict.claims}
        surviving = []
        texts = []
        for claim in draft.claims:
            finding = findings.get(claim.claim_id)
            if not finding:
                continue
            if finding.status == ClaimStatus.SUPPORTED:
                surviving.append(claim)
                texts.append(claim.text)
            elif finding.status == ClaimStatus.PARTIAL:
                surviving.append(claim)
                texts.append(claim.text + ' (partially supported)')
        if not surviving:
            return self._abstain(turn_id, evidence, verdict, iterations)
        return self._answered(turn_id, draft, verdict, evidence, iterations, False, claims=surviving, answer=' '.join(texts))

    def _abstain(self, turn_id, evidence, verdict, iterations, warning=None):
        titles = []
        for chunk in (evidence.chunks if evidence else []):
            title = (chunk.metadata or {}).get('title') or chunk.source or chunk.paper_id
            if title and title not in titles:
                titles.append(title)
        note = (' Evidence was found in ' + ', '.join(titles[:3]) + '.') if titles else ''
        return AnsweredTurn(turn_id=turn_id, answer='Not answerable from the attached papers.' + note, citations=[], confidence=groundedness_score(verdict), iterations=iterations, verified=False, low_confidence_warning=warning or 'Low confidence: verification did not approve this answer; unsupported claims may be flagged or omitted.', verification_url=f'/v1/turns/{turn_id}/verification')

