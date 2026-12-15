# Word ingest skill: project overview

Goal: skills that take a translator's Word document (84000 translation template), vet it, and load it into the 84000 Production Supabase database (`ivwvvjgudwqwjbclvfjy`). Working examples: **Toh 60, *The Meeting of Father and Son*** (`works.uuid` `61a1fa1f-a426-4fca-82e8-4cb061e07e29`, xmlId `UT22084-042-001`, Degé vol. 42, F.1.b–168.a) and the **template sample `84000_Sample_text.docx`** (all template artifacts, with Celso's comments). Owner: Jeff (digital editor). Started 2026-11-13.

## Policy

**Claude flags, does not correct, context-related issues.** Obvious errors may be corrected, but every correction is also flagged in the updated Word document. That document becomes the basis for ingest. **Keep flags few:** only what an editor must act on.

## Current scope: Pilot ingest for Toh 60

Changed by Celso, 2026-12-02 (was: local import testing). The local import of Toh 60 (`run/toh60_v4/`) was reviewed and accepted.

- **Production writes approved for Toh 60 only** (Celso's supervisor, 2026-12-02): passages, passage annotations, bibliography, titles, the source description, and **comments** (unresolved Word comments and pending links, with their `comment` anchors), written with **direct SQL** as in the local import (`apply-work-edits` does not yet cover the ingest; `findings/apply-work-edits-capabilities.md`).
- **Word comments in the glossary table are not ingested here.** They are imported in the second step, with the glossary staging import (see *Decisions made*).
- Production before the pilot (2026-12-02, read through the Studio MCP): Toh 60 has **no passages and no bibliography**; titles and `works.restriction` = false exist. No `--replace` is needed or allowed.
- **Pilot committed and checked (2026-12-03):** `run/toh60_prod_v1/`, see `claude/changelog.md`. Glossary in progress separately.
- Every production write is a dry run (ROLLBACK) first, reviewed, then committed. Existing rows touched (titles, `folio_annotations.source_description`) are exported beforehand so they can be restored.
- Glossary: unchanged (staging tables only, as below). Other works: production stays read-only.

### Previous scope: local import testing

Changed by Celso, 2026-11-24 (was: read-only).

- **Writes go only to Celso's local test copy of the database** (local Supabase stack from the `infra` repo: API `http://127.0.0.1:54321`, Postgres `127.0.0.1:54322`, Studio `:54323`; apps from `84000-apps`: `api-graphql` on `:3001`, `web-main` on `:4200`).
- **Production (`ivwvvjgudwqwjbclvfjy`) stays read-only.** No writes there in this phase.
  - **One exception (Jeff, 2026-11-24):** the glossary staging tables in the production `staging` schema (`schema/glossary-staging.md`). Jeff applied them himself in the SQL Editor; editors work in them directly. Nothing else in production is written.
- Before any write, confirm the target is the local stack (URL `127.0.0.1` / `localhost`), never the production project ref.
- **Write path: direct SQL** for now (Celso, 2026-11-24). The `apply-work-edits` review (`findings/apply-work-edits-capabilities.md`) is shared with Celso's supervisor.
- Local writes run from **Claude Code on Celso's Mac** (started in the `84000-apps` clone, whose `.mcp.json` points the Supabase MCP at the local stack). Cowork cannot reach the Mac's localhost ports.
- `make reset` in `infra` restores the local database to its seed; use it between test runs. (It does not recreate the glossary staging tables, which are not in the `infra` migrations.)

## The skills (see `design/two-skill-design.md`)

| Skill | Input | Outputs | Status |
|---|---|---|---|
| **1. Pre-ingest analysis** (`skills/pre-ingest-analysis/SKILL.md`) | translator's .docx | **Inspection report** + **updated .docx** (tracked changes + comments, originals kept) | **v3** (2026-11-24): full template mapping (`schema/template-mapping.md`); run on the template sample (`findings/sample_inspection_v2.md`: 4 critical template leftovers, 1 note, round trip OK); Celso's answers applied (v3.1). v2 run on Toh 60 (2026-11-17): `findings/toh60_inspection_v2.md`. **Toh 60 to re-run with v3.** |
| **2. Ingest** | vetted .docx from skill 1 | **Upload** (passages + annotations → glossary staging → bibliography), **QA report**, all issues as database **comments** | Not built. Converter v3 (`scripts/docx_ingest.py`) gives the draft payload with all template conversions; templates: Toh 60 + the sample. Dry-run first, then direct-SQL test writes to the **local** database only. |
| **3. Glossary import** (parse → stage → match → names → definitions → review → promotion) | glossary of the vetted .docx | rows in `staging.glossary_*`, editor review, promotion to `public.glossaries` | **Plan:** `design/glossary-import-plan.md`. **Staging tables live in production** (2026-11-24, `schema/glossary-staging.md`), empty. Skill not built; the v1 matcher (`glossary_match.py`) moves here. |

## Decisions made

By Jeff (2026-11-16):
- Two skills: **pre-ingest analysis** and **ingest**.
- **Flag, don't correct, context.** Obvious errors may be corrected *and* flagged.
- Claude's edits are **Word tracked changes**. **Ingest refuses** a document with unresolved tracked changes.
- **Critical flags block ingest.** All other flags are non-blocking database comments.
- **Original Word comments become database comments** (may be revisited).
- Database comment author: **Claude Digital Editor Agent**, `97a09bad-0203-48a9-ac78-f82baa79caf9`, role `reader`.
- **No database writes** in the current phase. *(Superseded 2026-11-24 by Celso: writes allowed to the local test database only; production stays read-only.)*
- Glossary instances are annotated after passages. Bibliography goes to the `bibliographies` table.

By Jeff (2026-11-24, glossary import):
- Glossary import follows Jeff's six steps (staging table, Word processing, authority assignment, name validation, definition comparison, “use standard” linked to the standard definition or, failing that, a definition copied from another publication). Plan: `design/glossary-import-plan.md`.
- **New glossary staging tables in the `staging` schema, in production** (approved exception to read-only). **Editors work in them directly** (RLS like `public.glossaries`). **Not** in the `infra` repo migrations. Applied by Jeff via the SQL Editor; verified.
- **`public.stg_glossaries`** (empty, pre-existing): **leave it as it is.** Nothing is done to it; the import does not use it.

By Celso (2026-11-17):
- `<q>…</q>` → `blockquote` span at ingest; not flagged when well-formed (B3).
- `<break>` → `leading-space` annotation at ingest; not flagged (B1).
- `<Reference Toh N [note]>` → pending-link comment (or “published” note) over the preceding word, tag deleted; only malformed tags are critical (B2).
- `parent` follows the heading outline in **all sections** (B5 + follow-up).
- `passages.toh` filled only for works with Toh-variant passage versions; null for Toh 60 (B6). *(2026-12-14: null for Toh-variant works too; see below.)*
- Sponsorship placeholder is non-critical.
- Italics auto-classified; English emphasis and any doubt → `span` `[{"text-style":"emphasis"}]`; `distinct` treated as equivalent; never flagged.
- Glossary: pre-ingest checks structure only. A blank Tibetan cell is valid. Authority, name and definition questions (E3–E6) move to post-ingest staging.
- Word comment authors: mapped to a database account if found; otherwise authored by the Claude account naming the original author.

By Celso (2026-11-24, template sample and style list):
- Ingest begins at **List of Titles**; the team, categories and keywords tables are ignored.
- Titles: nine fixed slots → `titles` (`eft:mainTitle` / `eft:longTitle` / `eft:otherTitle`, languages per slot); Additional Titles → other titles; Canonical Reference → source description; Tantra checkbox → `works.restriction`.
- Heading 1 texts are fixed and define the sections. Body title: 1st paragraph `body-title-honorific`, 2nd `body-title-main`. Chapters marked chapter/section by markup after import.
- Paragraph styles: Heading n → header passages with heading levels by outline; Verse → line-group (hard break) + lines (hard and soft breaks); Block → blockquote; Block-Verse → blockquote + verse; Mantra → indent; Mantra-Block → indent + blockquote; Mantra-Block-Verse → indent + blockquote + verse; Trailer → trailer.
- Lists → `list` with child `list-item`s. Tables (intro, notes) → table annotations.
- Small caps for ᴄᴇ / ʙᴄᴇ; links to 84000 passages are converted to dynamic internal links by markup.
- Lists: `list-item-style` `dots` / `numbers` / `letters` / `roman_numerals` on the `list`, sub-lists `{"nesting": k}`, `list-spacing` `horizontal`. Bold → `text-bold`, underline → `underline`.
- Source description → `folio_annotations.source_description` (`work_uuid` + `annotation_type` = `work`), replacing the old value. Title placeholders ignored with one reminder comment. Folio markers converted in the translation body only.
- **Scope → local import testing** (writes to the local test database only; see *Current scope*).
- **Write path → direct SQL** for local testing. `apply-work-edits` cannot write lists, tables, comments or bibliography (`findings/apply-work-edits-capabilities.md`); may be revisited with the supervisor.

By Celso (2026-12-02):
- **Scope → Pilot ingest for Toh 60** in production, direct SQL, approved by Celso's supervisor (see *Current scope*). Comments and pending links are part of the ingest.
- **Titles are only added, never replaced** (2026-12-03, after the pilot): the ingest inserts each title from the Word document unless the work already has one with the same type, language and content. Existing titles, placeholders included, stay even when they duplicate a type and language; the digital editors deduplicate and clean up titles by hand in a later step. (The Toh 60 pilot still replaced two main titles; Celso cleans those up by hand.)
- **The source description is always replaced** from Canonical Reference, as in the pilot.
- **Deployment:** the stage4-ingest docs and scripts stay in `84000-apps/stage4-ingest/` (git-ignored) for now. When the ingest is ready, it is removed from `.gitignore` and proposed in a pull request on its own branch; Grant reviews it and decides how it joins the studio plugin.
- **Word comments on glossary rows are never written by the ingest (skill 2)**, for any work. They are imported with the glossary staging import (skill 3), on the staged entry, and become comments on the glossary entry at promotion. The ingest lists them in its result as deferred, not as a problem.

By Celso (2026-12-14, Toh-variant works, first case Toh 772 / 907):
- Three extra rules only: Toh list `Toh 772, Toh 907` checked against production `works.toh` (not merged → critical S-TOHVAR); one source description per Toh, one paragraph each, written to that Toh's work-level `folio_annotations` row; folio markers `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (markers for only some variants → reminder comment, still ingested). Bampo markers left as they are. Spec: `design/toh-variant-works.md`.

## Open decisions

- ~~Detailed rule for filling `passages.toh` on multi-Toh works.~~ Settled 2026-12-14 (Celso): Toh-variant works keep `passages.toh` null; three extra rules only (`design/toh-variant-works.md`).
- Glossary import: the open questions in `design/glossary-import-plan.md` (auto-accepting matched rows, new-authority approval and headword, copied definitions, promoting a definition to standard, append vs prepend, `termType`, the 5,355 legacy `overrideWithStandard` rows without a definition), and how pending-link comments attach to staged definitions.
- Template mapping questions (6), listed in `schema/template-mapping.md`: additional-title language, table labels, folio character style, passage merging, typed heading tags, chapter heading type.
- Long-term write path for production (direct SQL vs `apply-work-edits`, possibly extended): supervisor to decide.

## Next steps

1. Install Claude Code on Celso's Mac and connect it to the local stack (see *Working notes*); confirm it reaches the local database and that Toh 60 exists locally (the seed holds only toh145, toh251, toh90001; `scripts/refresh-seed.py --work toh60 --local` seeds one large work).
2. Copy the project scripts and schema docs into a local folder Claude Code can read.
3. Celso prepares the documents for the test ingest (sample: fix the out-of-range folio marker).
4. Re-run Toh 60 with pre-ingest v3 (regression check).
5. Build **skill 2 (ingest)**, dry-run first, then write to the local database with SQL, using Toh 60 and the sample as templates:
   - refuse unresolved tracked changes or critical comments;
   - resolve folios/bampos to `mention`s, endnote links to uuids, `reflink`s and 84000 hyperlinks to pending comments (publication status lookup);
   - write titles, `folio_annotations.source_description` and `works.restriction` from the front matter;
   - turn Word comments (author lookup) and Claude flags into database comments;
   - produce the QA report as a round-trip check (re-read from the local database).
6. Build **skill 3 (glossary import)** on the live staging tables: parse → stage a Toh 60 batch → authority matching → name validation → definition comparison and fallback → editor review → promotion. Strip soft hyphens (U+00AD) on the database side in the matcher.
7. Package skill 1 via `propose_skills` once the review confirms the output.

## Docs in this project

| Doc | Contents |
|---|---|
| `design/two-skill-design.md` | Skill design, decisions (Jeff, Celso), comment conventions, critical-flag list, refinements |
| `design/glossary-import-plan.md` | Glossary import plan (steps, decision rules, open questions) |
| `design/toh-variant-works.md` | **Toh-variant works** (one work under several Tohs, e.g. Toh 772 / 907): Toh list, one source description per Toh, `[Fx…]` / `[Fy…]` folio markers (rules v3.3, 2026-12-14) |
| `schema/glossary-staging.md` | **Glossary staging tables** (live in production): design, constraints, audit, access, verification, tests |
| `sql/20261124_staging_glossary_tables.sql` | Staging tables v1.1 (as applied in production; idempotent) |
| `sql/test_staging_glossary_tables.sql` | Constraint and blocker-view tests (scratch database only) |
| `sql/test_staging_glossary_access.sql` | RLS and decision-audit tests (scratch database only) |
| `rules/formatting-rules.md` | **Rule catalogue v3** (IDs, classes, detection, fix) shared by the skills |
| `schema/template-mapping.md` | **Word template → database mapping** (zones, front matter, passages, styles, lists, tables, inline), open questions |
| `skills/pre-ingest-analysis/SKILL.md` | Skill definition for pre-ingest analysis (v3) |
| `findings/apply-work-edits-capabilities.md` | What the Studio `apply-work-edits` tool can and cannot write for the ingest (2026-11-24) |
| `findings/sample_inspection_v2.md` | Template sample pre-ingest report (rules v3.1) |
| `findings/toh60_inspection_v2.md` | Toh 60 pre-ingest report v2 |
| `findings/toh60_inspection_v1.md` | Toh 60 pre-ingest report v1 (superseded) |
| `findings/toh60-docx-inspection.md` | Earlier exploratory inspection (structure, italics survey, glossary inspection) |
| `schema/passages-and-annotations.md` | DDL of the two target tables, triggers, write-order implications |
| `schema/data-conventions.md` | Passage/annotation conventions (incl. lists, tables, links), heading-outline `parent` scheme, tag conversions, folios lookup |
| `schema/glossary-conventions.md` | Glossary model, pre-ingest structure check, Word → glossaries mapping, matching algorithm (staging) |
| `schema/comments-and-studio-write-path.md` | Comments model, pending-link comments, Studio `apply-work-edits` (reference) |
| `scripts/run_preingest.sh` | Driver v3: converter → glossary structure → unpack/merge → writer → zip → validate → round trip → report |
| `scripts/docx_ingest.py` | Converter v3 (passages, front matter, styles, lists, tables, outline parents, tag conversions, italics, findings) |
| `scripts/glossary_parse.py` | Glossary parser + structure check (G-STRUCT), standard-definition markers |
| `scripts/preingest_docx.py` | Writes the updated .docx v3 (tracked changes, comments, log) |
| `scripts/verify_roundtrip.py` | Accept-all → re-convert → compare labels/text; original comments kept; `compare_db` for the ingest's database round trip |
| `scripts/ingest_sql.py` | **Skill 2 ingest** (direct SQL): passages, annotations, bibliography, titles, source description, restriction, comments; dry run by default, `--commit`; local by default, `--production` for approved pilot works only |
| `scripts/build_report.py` | Builds the inspection report v3 |
| `scripts/accept_all.py` | Test helper: accept all tracked changes (LibreOffice can't on large docs) |
| `scripts/glossary_match.py` | Authority scorer (v1; for the glossary import) |
| `claude/changelog.md` | Changes, newest first |

Updated .docx files are not stored in the project (text only). They are delivered in the chat and can be regenerated with `run_preingest.sh`.

## Working notes (tooling)

- **Production:** read-only SELECTs via Supabase notebooks (the connector has no `execute_sql`; a write cell needs a confirmation form that can time out, so Jeff runs approved DDL himself in the SQL Editor). Studio draft snapshots (`work-grep` on `annotations/annotations.jsonl`) are a quick way to check stored annotation shapes.
- **Local test database:** reached only from Claude Code on Celso's Mac. Cowork's cloud workspace and its shell on the Mac (a VM) cannot reach the Mac's `localhost`. `84000-apps/.mcp.json` already declares the local Supabase MCP (`http://127.0.0.1:54321/mcp`); `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres` is the fallback. `make status` in `infra` prints local URLs and keys.
- **Claude Code install (macOS):** `curl -fsSL https://claude.ai/install.sh | bash` (or `brew install --cask claude-code`); the launcher is `~/.local/bin/claude`, which must be on `PATH`. Check with `claude --version` / `claude doctor`.
- Large results come back as a saved file. Parse it locally.
- Bulk lookups: one newline-separated string literal + `regexp_split_to_table`.
- `information_schema.role_table_grants` shows nothing useful from a notebook; read `pg_class.relacl` / `pg_namespace.nspacl` to check grants.
- SQL tests run on a scratch PostgreSQL 16 in the workspace with stubs for `auth.uid()` (setting `test.uid`), `app_permission` and `authorize()` (setting `test.perms`).
- The docx skill helpers used are `merge_runs.py`, `comment.py` (`add_comment`) and `office/validate.py`. LibreOffice `accept_changes.py` silently does nothing on the 440-page Toh 60 document, hence `accept_all.py`. LibreOffice's PDF export does not show comments.
- Comment markers inside endnotes stop LibreOffice from opening the file, so endnote flags are anchored on the body reference mark.
- Scripts run with `python3 -I` on an untrusted .docx copied into its own folder.
