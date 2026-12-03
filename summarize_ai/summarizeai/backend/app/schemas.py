from datetime import datetime

from pydantic import BaseModel, Field


class SummaryCreate(BaseModel):
    original_text: str = Field(..., min_length=1)
    summary_text: str = Field(..., min_length=1)
    model: str = "Xenova/bart-large-cnn"
    input_words: int = 0
    output_words: int = 0


class SummaryOut(BaseModel):
    id: int
    original_text: str
    summary_text: str
    model: str
    input_words: int
    output_words: int
    created_at: datetime

    model_config = {"from_attributes": True}
