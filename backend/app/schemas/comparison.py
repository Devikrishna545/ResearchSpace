from datetime import datetime
from pydantic import BaseModel, Field


class MatrixRow(BaseModel):
    dimension: str
    cells: dict[str, str] = Field(default_factory=dict)


class Commonality(BaseModel):
    text: str
    paper_labels: list[str] = Field(default_factory=list)
    paper_ids: list[str] = Field(default_factory=list)


class Contradiction(BaseModel):
    topic: str
    paper_a: str
    paper_a_claim: str
    paper_b: str
    paper_b_claim: str
    paper_a_id: str | None = None
    paper_b_id: str | None = None


class Gap(BaseModel):
    description: str
    category: str = "research_gap"
    supporting_paper_labels: list[str] = Field(default_factory=list)
    supporting_paper_ids: list[str] = Field(default_factory=list)


class ComparisonMatrix(BaseModel):
    dimensions: list[str] = Field(default_factory=list)
    rows: list[MatrixRow] = Field(default_factory=list)
    commonalities: list[Commonality] = Field(default_factory=list)
    contradictions: list[Contradiction] = Field(default_factory=list)
    paper_label_map: dict[str, str] = Field(default_factory=dict)


class CompareRequest(BaseModel):
    paper_ids: list[str]
    refresh: bool = False


class ComparisonReportSummary(BaseModel):
    id: str
    paper_ids: list[str] = Field(default_factory=list)
    confidence: float = 0.0
    generated_at: datetime


class ComparisonReportDTO(BaseModel):
    id: str | None = None
    space_id: str | None = None
    paper_ids: list[str] = Field(default_factory=list)
    matrix: dict = Field(default_factory=dict)
    commonalities: list[Commonality] = Field(default_factory=list)
    contradictions: list[Contradiction] = Field(default_factory=list)
    gaps: list[Gap] = Field(default_factory=list)
    confidence: float = 0.0
    verified: bool = False
    low_confidence_warning: str | None = None
    paper_labels: dict[str, str] = Field(default_factory=dict)
    generated_at: datetime | None = None
