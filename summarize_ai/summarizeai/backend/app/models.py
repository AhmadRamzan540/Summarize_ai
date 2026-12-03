from datetime import datetime

from sqlalchemy import Column, DateTime, Integer, String, Text

from .database import Base


class Summary(Base):
    __tablename__ = "summaries"

    id = Column(Integer, primary_key=True, index=True)
    original_text = Column(Text, nullable=False)
    summary_text = Column(Text, nullable=False)
    model = Column(String(128), nullable=False, default="Xenova/bart-large-cnn")
    input_words = Column(Integer, nullable=False, default=0)
    output_words = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
