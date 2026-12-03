from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db

router = APIRouter(prefix="/api/summaries", tags=["summaries"])


@router.post("", response_model=schemas.SummaryOut, status_code=201)
def create_summary(payload: schemas.SummaryCreate, db: Session = Depends(get_db)):
    row = models.Summary(**payload.model_dump())
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.get("", response_model=list[schemas.SummaryOut])
def list_summaries(
    limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)
):
    return (
        db.query(models.Summary)
        .order_by(models.Summary.created_at.desc(), models.Summary.id.desc())
        .limit(limit)
        .all()
    )


@router.delete("/{summary_id}", status_code=204)
def delete_summary(summary_id: int, db: Session = Depends(get_db)):
    row = db.query(models.Summary).filter(models.Summary.id == summary_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Summary not found")
    db.delete(row)
    db.commit()
    return None
