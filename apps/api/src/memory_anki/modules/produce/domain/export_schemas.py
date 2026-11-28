from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

QuestionType = Literal["single_choice", "multiple_choice", "true_false", "fill_blank", "matching", "ordering", "categorization", "short_answer"]


class ExportScope(BaseModel):
    subject_ids: list[int] = Field(default_factory=list)
    chapter_ids: list[int] = Field(default_factory=list)
    palace_ids: list[int] = Field(default_factory=list)


class ExportFilters(BaseModel):
    learning_status: Literal["all", "learned", "unlearned"] = "all"
    review_states: list[Literal["due", "weak"]] = Field(default_factory=list)
    question_status: Literal["all", "wrong", "unanswered", "marked"] = "all"
    wrong_band: Literal["all", "once", "repeated", "latest_wrong"] = "all"
    question_types: list[QuestionType] = Field(default_factory=list)
    source: Literal["all", "exam", "ai"] = "all"
    only_palaces_with_matching_questions: bool = False


class MindMapExportOptions(BaseModel):
    enabled: bool = True
    mode: Literal["full", "matched_units"] = "full"
    include_node_ids: bool = False
    include_marks: bool = True
    include_memory_state: bool = False
    include_highlights: bool = True


class QuestionExportOptions(BaseModel):
    enabled: bool = True
    include_options: bool = True
    include_answers: bool = True
    include_analysis: bool = True
    include_attempt_stats: bool = False
    include_source: bool = True
    include_bound_nodes: bool = False


class ExportContentOptions(BaseModel):
    mindmap: MindMapExportOptions = Field(default_factory=MindMapExportOptions)
    questions: QuestionExportOptions = Field(default_factory=QuestionExportOptions)


class ExportBundleRequest(BaseModel):
    scope: ExportScope = Field(default_factory=ExportScope)
    filters: ExportFilters = Field(default_factory=ExportFilters)
    content: ExportContentOptions = Field(default_factory=ExportContentOptions)
    layout: Literal["palace_first", "maps_first"] = "palace_first"
    format: Literal["markdown", "text", "json"] = "markdown"
    prompt: str = Field(default="", max_length=20000)
    response_mode: Literal["preview", "full"] = "preview"

    @model_validator(mode="after")
    def require_content(self):
        if not self.content.mindmap.enabled and not self.content.questions.enabled:
            raise ValueError("请至少选择一种导出内容。")
        return self


class ExportStats(BaseModel):
    chapter_count: int
    palace_count: int
    unit_count: int
    question_count: int
    char_count: int
    estimated_tokens: int


class ExportBundleResponse(BaseModel):
    content: str
    stats: ExportStats
    suggested_filename: str
    truncated: bool
    notices: list[str]


class ExportCatalogPalace(BaseModel):
    id: int
    title: str
    subject_ids: list[int]
    chapter_ids: list[int]
    primary_chapter_id: int | None
    due: bool
    wrong: bool


class ExportCatalogResponse(BaseModel):
    subjects: list[dict[str, Any]]
    chapters: list[dict[str, Any]]
    palaces: list[ExportCatalogPalace]
