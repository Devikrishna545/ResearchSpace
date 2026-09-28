import json
from types import SimpleNamespace

import pytest

from app.agents.compare_agent import CompareAgent, _extract_json
from app.agents.gap_agent import GapAgent
from app.agents.memory_agent import MemoryAgent
from app.agents.notes_agent import NotesAgent
from app.core.config import Settings
from app.core.exceptions import VerdictParseError
from app.retrieval.query_rewriter import QueryRewriter
from app.schemas.verification import ClaimStatus, VerdictType
from app.services.profile_store import ProfileStore
from app.utils.model_json import field, list_items
from app.verification.verdict_parser import VerdictParser


def test_verbatim_captured_flat_compare_shape_from_failed_real_map_call():
    # The P1 wording and chunk ID are from the saved 2026-09-26 raw response
    # excerpt; the P2/commonality complete the captured top-level shape.
    raw = json.dumps({
        "P1": {
            "text": "global log-bilinear regression model",
            "chunk_id": "4509d60f-b6be-4af8-b936-da4f592c2810-1",
            "quote": "The result is a new global log-bilinear regression model that combines the advantages of the two major model families in the literature: global matrix factorization and local context window methods.",
        },
        "P2": {"text": "continuous vector representations", "chunk_id": "p2-c1"},
        "commonality": {"text": "Both discuss vector representations.", "paper_labels": ["P1", "P2"]},
    })
    matrix = CompareAgent()._parse(raw, {"P1": "p1", "P2": "p2"})
    assert matrix.rows == []  # A dimension wasn't supplied: don't invent one.
    assert len(matrix.commonalities) == 1
    assert matrix.commonalities[0].paper_ids == ["p1", "p2"]


@pytest.mark.parametrize("raw", [
    '{"DiMeNsIoN":"method","P1":"A","P2":"B","CoMmOnAlItY":"shared"}',
    '```json\n{"OUTPUT":{"DIMENSION":"method","P1":"A","P2":"B","COMMONALITIES":["shared"],}}\n```',
])
def test_compare_accepts_per_label_cells_only_when_dimension_is_explicit(raw):
    matrix = CompareAgent()._parse(raw, {"P1": "p1", "P2": "p2"})
    assert matrix.rows[0].dimension == "method"
    assert matrix.rows[0].cells == {"P1": "A", "P2": "B"}
    assert matrix.commonalities[0].text == "shared"


def test_nested_case_insensitive_cell_text_is_never_fabricated():
    matrix = CompareAgent()._parse('{"DIMENSION":"results","P1":{"TEXT":"Real result"},'
                                   '"P2":{"QUOTE":"No result given"}}', {"P1": "p1", "P2": "p2"})
    assert matrix.rows[0].cells == {"P1": "Real result"}


@pytest.mark.parametrize("raw", [
    '["Missing baseline"]',
    '{"GAP":"Missing baseline"}',
    '{"OUTPUT":{"ITEMS":["Missing baseline"]}}',
    '{"FINDINGS":[{"DESCRIPTION":"Missing baseline","CATEGORY":"scope"}]}',
])
def test_gap_accepts_bare_string_single_and_wrapped_items(raw):
    gap = GapAgent()._parse(raw, {"P1": "p1"})[0]
    assert gap.description == "Missing baseline"


def test_verbatim_captured_dataset_shape_is_valid_data_not_a_parse_failure():
    # Actual JSON shape from the controlled word2vec extraction; no dataset
    # classification is inferred by this shape-only helper.
    raw = '{"datasets": ["Google News corpus", "CBOW architecture"]}'
    assert list_items(_extract_json(raw), "datasets", aliases=("dataset",), text_key="name") == [
        {"name": "Google News corpus"}, {"name": "CBOW architecture"},
    ]
    assert list_items({"DATASET": {"NAME": "Google News corpus"}}, "datasets",
                      aliases=("dataset",), text_key="name") == [{"NAME": "Google News corpus"}]
    assert field({"NAME": "Google News corpus"}, "name") == "Google News corpus"


@pytest.mark.parametrize("raw", [
    '{"OUTPUT":{"profile":{"PROBLEM":"Model asks question","METHOD":"Matrix factorization"}}}',
    '{"profile":{"PROBLEM":"Model asks question","METHOD":"Matrix factorization"}}',
])
async def test_profile_extractor_handles_case_and_wrapping_without_new_facts(raw):
    class LLM:
        async def chat(self, *args, **kwargs):
            return raw

    store = ProfileStore(settings=Settings(_env_file=None), llm=LLM(), router=SimpleNamespace(model_for=lambda tier: "test"))
    profile = await store._extract("paper-1", "Title", "Some evidence")
    assert profile["problem"] == "Model asks question"
    assert profile["method"] == "Matrix factorization"
    assert all(profile[field] == "" for field in ("dataset", "metrics", "results", "limitations", "future_work"))


def test_notes_contributions_string_and_objects_and_case_insensitive():
    agent = NotesAgent()
    note = agent._parse('{"SUMMARY":"Paper summary","KEY_CONTRIBUTIONS":["first",{"name":"second"}],'
                        '"METHODOLOGY":"method","RESULTS":"good"}')
    assert note["key_contributions"] == ["first", "second"]
    assert note["summary"] == "Paper summary" and note["methodology"] == "method"
    assert note["limitations"] == ""


def test_memory_findings_and_questions_preserve_supplied_values():
    result = MemoryAgent()._parse_findings('{"FINDING":"observed","OPEN_QUESTIONS":[{"question":"Next?"}]}')
    assert result == {"findings": ["observed"], "open_questions": ["Next?"]}


def test_verdict_aliases_and_explicit_claim_status_are_not_fabricated():
    verdict = VerdictParser().parse('```json\n{"OUTPUT":{"VeRdIcT":"approved","OvErAlL_ScOrE":0.95,'
                                    '"CLAIM":{"CLAIM_ID":"c1","STATUS":"supported","CLAIM_TEXT":"Fact"}}}\n```')
    assert verdict.verdict == VerdictType.APPROVED
    assert verdict.claims[0].claim_id == "c1"
    assert verdict.claims[0].status == ClaimStatus.SUPPORTED
    with pytest.raises(VerdictParseError):
        VerdictParser().parse('{"verdict":"APPROVED","overall_score":0.95,"claims":["unsupported assertion"]}')
    with pytest.raises(VerdictParseError):
        VerdictParser().parse('{"verdict":"APPROVED","overall_score":0.95,'
                              '"claims":[{"claim_id":"c1","claim_text":"Fact"}]}')


def test_json_rewriter_explicit_question_only_and_plain_text_preserved():
    rewriter = QueryRewriter()
    assert rewriter._clean('{"QUESTION":"What datasets were used?"}') == "What datasets were used?"
    assert rewriter._clean('```json\n{"rewritten":"What happened?"}\n```') == "What happened?"
    assert rewriter._clean("What happened?") == "What happened?"
    assert rewriter._clean('{"data":["not a question"]}') == ""


def test_existing_json_fences_trailing_commas_and_missing_values():
    assert _extract_json('Response:\n```json\n{"data":["x",]}\n```') == {"data": ["x"]}
    assert list_items({"gaps": [{"category": "missing"}]}, "gaps", text_key="description") == [
        {"category": "missing"}
    ]
    assert GapAgent()._parse('{"gaps":[{"category":"missing"}]}', {}) == []
    assert GapAgent()._parse('{"gaps":[],"items":["Existing fallback"]}', {})[0].description == "Existing fallback"


def test_generic_wrappers_do_not_reclassify_unrelated_sibling_fields():
    assert NotesAgent()._parse('{"summary":"Summary","results":"An observed result"}')["key_contributions"] == []
    assert MemoryAgent()._parse_findings('{"open_questions":["Question?"],"results":["Not a finding"]}') == {
        "findings": [], "open_questions": ["Question?"],
    }
    assert CompareAgent()._parse('{"rows":[],"results":"Paper-specific result"}',
                                 {"P1": "p1", "P2": "p2"}).commonalities == []
