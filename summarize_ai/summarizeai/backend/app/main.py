from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import Base, engine
from .routes import summaries

# Creates the summaries table on first start (SQLite locally,
# Postgres/Neon in production). database/schema.sql is the same
# table written out by hand for Neon.
Base.metadata.create_all(bind=engine)

app = FastAPI(title="SummarizeAI API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    # The frontend is a static site served from Vercel; restrict this
    # to your own domain in production if you prefer.
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

app.include_router(summaries.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "summarizeai-api"}


@app.get("/")
def root():
    return {"service": "SummarizeAI API", "docs": "/docs"}
