from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class PegIn(BaseModel):
    id: int | None = None
    parent_id: int | None = None
    name: str = ""
    content: str = ""
    sort_order: int = 0
    children: list[PegIn] = Field(default_factory=list)


class PalaceCreate(BaseModel):
    title: str = ""
    description: str = ""
    subject_ids: list[int] = Field(default_factory=list)
    pegs: list[PegIn] = Field(default_factory=list)


class PalaceUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    created_at: datetime | None = None
    pegs: list[PegIn] | None = None


class PalaceKnowledgeBindingUpdate(BaseModel):
    subject_ids: list[int] = Field(default_factory=list)
    chapter_ids: list[int] = Field(default_factory=list)
    primary_chapter_id: int | None = None
    base_revision: int = Field(ge=0)
    operation_id: str = Field(min_length=1, max_length=120)
