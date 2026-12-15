# stage4-ingest (local copy of the "Stage 4 skill development" project)

The Stage 4 ingest skills, scripts and design docs, mirrored from the claude.ai "Stage 4 skill development" project (first copied 2026-11-24, synced 2026-12-15). Ingest run outputs (`run/`) and source manuscripts (`input/`) are kept locally and git-ignored.

- **Start here:** `claude/README.md` (scope, decisions, next steps), then `schema/template-mapping.md` and `schema/data-conventions.md`.
- The claude.ai project is the source of truth. Changes made here do not flow back automatically: copy anything worth keeping back into the project.
- **Scope:** writes go only to the **local** Supabase stack (`127.0.0.1:54321` / Postgres `127.0.0.1:54322`). Production (`ivwvvjgudwqwjbclvfjy`) is read-only.
- Not copied: `findings/toh60_inspection_v1.md` (superseded by v2; still in the project).
- `scripts/docx_ingest.py`: its internal sentinel characters are written as explicit ``–`` escapes; `glossary_parse.py` / `preingest_docx.py` write BOM and zero-width space as `﻿` / `​`. Behaviour is unchanged.
- The pre-ingest scripts need `lxml` and the docx skill helpers (`merge_runs.py`, `comment.py`, `office/validate.py`); see `scripts/run_preingest.sh`.
