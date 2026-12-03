-- SummarizeAI — summaries table (Postgres / Neon).
-- Local dev does not need this file: SQLAlchemy creates the table
-- automatically in the SQLite file. Run it once on Neon if you want
-- the table created by hand instead.
CREATE TABLE IF NOT EXISTS summaries (
    id SERIAL PRIMARY KEY,
    original_text TEXT NOT NULL,
    summary_text TEXT NOT NULL,
    model VARCHAR(128) NOT NULL DEFAULT 'Xenova/bart-large-cnn',
    input_words INTEGER NOT NULL DEFAULT 0,
    output_words INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_summaries_created_at ON summaries (created_at DESC);
