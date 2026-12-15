# Changelog

Changes to the Word ingest skill project. Newest first.

## 2026-12-15 (later): Toh 772 / 907 committed to the local stack

- Local ingest from Claude Code (`127.0.0.1:54322`; production untouched), run `run/toh772-907_v2/`: dry run, then COMMIT, OK with 0 problems both times. **No script changes were needed.**
- Result: 150 passages, 287 annotations + 5 comment anchors, 17 bibliography rows, 9 titles added, 5 comments. Checked afterwards: 13 folio mentions with `toh772` (vol. 96) and 13 with `toh907` (vol. 101), no other annotation with a Toh, `passages.toh` null, one source description per Toh row, labels `1.` / 1.1–1.82 / c.1; i.1 written as a plain `link` (toh543 not in the local database). Reviewed by Celso in the local editor: accepted.
- Open doc point: `ingest_sql.py` looks folio markers up in each Toh's whole volume, not only its work-level range as `design/toh-variant-works.md` says. Harmless here (out-of-range markers are caught by the pre-ingest range check); reword the doc or narrow the lookup.

## 2026-12-15: Ingest script for Toh-variant works; 84000 link standard

- **Decisions (Celso):**
  - folio mentions in a Toh-variant work carry their variant's Toh in `passage_annotations.toh` (`[Fx.105.b]` → `toh772`, `[Fy.233.a]` → `toh907`) and in the mention content, so each shows only in that Toh's view; the reader displays the plain `[F.105.b]`. Only folio mentions get this; everything else is shared or finalised by the digital editor;
  - one source description per Toh row;
  - **84000 hyperlinks (standard for all works):** `internal-link` to the target work when it can be looked up, else `link` with the original href; a link to a specific passage also gets the comment “MARKUP: convert this link to a mention”.
- `scripts/ingest_sql.py`: folio maps per Toh (strict per-Toh `folio_annotations` row); variant Toh on folio and bampo mentions; one source-description UPDATE per Toh; a re-check that the work holds every listed Toh; `resolve_links()` (work by its `folio_annotations` Toh, passage by xmlId; also matches `84000.co`); MARKUP comment replaces the old I-LINK comment; backup and export cover all work-level rows; console lines for variants, source descriptions and links.
- `scripts/verify_roundtrip.py` (`compare_db`): each folio/bampo mention is compared with its expected Toh (row and content) instead of the single work Toh.
- `scripts/preingest_docx.py`: a re-run does not add Claude's comments that are already in the document (log `existing_claude_comments_kept`).
- **Checked offline** (no database in the cloud workspace; psql replaced by a stand-in): Toh 772 / 907 gives 13 `toh772` + 13 `toh907` folio mentions, no other annotation with a Toh, two source-description UPDATEs, i.1 → `internal-link` (work) when toh543 is in the database and `link` when it is not; passage links → `internal-link` (passage) + MARKUP comment; a single-Toh work unchanged; round trip OK in every case.
- **Input document:** the editor's ingest copy came back from Google Docs, which dropped the custom styles (Mantra-Block ×22, Verse ×3, Trailer ×2), turned the 51 endnotes into footnotes and kept Claude's two tracked changes. Rebuilt in Word format as `input/toh772-907_stage4-ingest_word.docx` from pre-ingest v1: all changes accepted, the two resolved critical comments removed, the editor's two edits applied (ac.2 “Celso”; n.16 tag removed and kept as Celso Wilkinson's comment on “xx”). Text identical to the editor's copy (820 body paragraphs, 51 notes). **Keep the document in Word format** between pre-ingest and ingest.
- **Pre-ingest v2** `run/toh772-907_v2/`: 0 critical, 0 changes, 4 non-critical flags already in the document (not added again), 5 Word comments; validator and round trip OK. Ready for the local ingest from Claude Code (the cloud session still cannot reach the local database).

## 2026-12-14 (later): Pre-ingest v3.3 run on Toh 772 / 907

- **Production checks** (read-only, Studio MCP): Toh 772 and Toh 907 resolve to one work, `77818aef-…` (xmlId `UT22084-096-021`), `works.toh` = toh772, toh907: merged, so S-TOHVAR passes. Work-level folio ranges: Toh 772 vol. 96 F.105.b–111.b; Toh 907 vol. 101 F.233.a–239.a. The work is published in production (TEI migration); the ingest goes to the local stack only.
- **Run** `run/toh772-907_v1/` (report: `findings/toh772-907_inspection_v1.md`): 150 passages, 287 annotations; **2 critical** (C-MARKUP n.16: the translator's “<MARKUP link to milestone …>” request with an “xx” placeholder; C-TEMPLATE ac.2: “TECHNICAL EDITOR”), 2 tracked changes (F-SRCDESC; F-CELLBREAK person-27), 4 notes (C-SPONSOR; C-STANZA ×3, two-line stanzas 1.13–1.15). Toh list already standard; both source descriptions matched to their Tohs; folio markers complete for both variants (13 `[Fx…]` F.105.b–111.b, 13 `[Fy…]` F.233.a–239.a, continuous, in range), so no C-FOLIOVAR. Validator passed; round trip OK (labels identical, front matter OK).
- **Scripts (rules v3.3)**:
  - `docx_ingest.py`: `--toh` takes production `works.toh` (`toh772,toh907`); `--work-meta` (each Toh's folio range); Toh list, source descriptions and variant letters in `front`; findings S-TOH / S-TOHVAR / C-SRCDESC / C-FOLIOVAR; folio markers `[Fx.n.a]` (and loose forms) with their `variant`; **single-chapter labels**: a translation without chapter headings is labelled `1.1` … with the body title `1.`, as in production (it took `c.N` before and clashed with the colophon).
  - `preingest_docx.py`: F-TOHLIST, F-FOLIOVAR (unassignable marker → C-MARKUP), F-SRCDESC as a **tracked paragraph split** (here the two descriptions were separated by a space and a soft line break); F-CELLBREAK / F-TRAILCOMMA fix for variant lists (see rules v3.3 changelog).
  - `build_report.py`: Toh-variant front matter, folio continuity and range per variant, the real list of tracked changes already in the source (was hard-coded “none”).
  - `verify_roundtrip.py`: `--work-meta`; front-matter check after accept-all (Tohs, one description per paragraph, Toh list standard).
  - `run_preingest.sh`: optional work-meta argument; file label `toh772-907`; a source that already holds tracked changes (here 1 × `Editor`, 2026-10-20, a space in a glossary definition) is analysed as an accepted copy, and the changes are kept in the output.
- **For the ingest** (next): `ingest_sql.py` to write one source description per Toh row, folio mentions with the variant's Toh and plain `[F.n.a]` text, and the single-chapter labels; its I-LINK pattern misses `84000.co/translation/…` links (i.1 links to `https://84000.co/translation/toh543`).

## 2026-12-14: Project brought up to date with the local ingest work

The ingest runs from Claude Code on Celso's Mac, so the scripts and docs changed in `84000-apps/stage4-ingest/` from 2026-11-25 to 2026-12-03 had not reached this project. Copied back now (Toh 60 run files and findings left out: Toh 60 is already in production):

- **`scripts/ingest_sql.py`** (new here): skill 2, the direct-SQL ingest. Passages, annotations, bibliography, titles (add only), source description, `works.restriction`, Word comments and pending-link / I-LINK comments; dry run (ROLLBACK) by default, `--commit`; local by default, `--production` for approved pilot works only (`PILOT_WORKS`: Toh 60); backup of touched rows; QA round trip against the database. History in the 2026-11-25 to 2026-12-03 entries below.
- **`scripts/docx_ingest.py`**: Word comment ranges recorded as `word_comment` annotations (used by `ingest_sql.py`).
- **`scripts/verify_roundtrip.py`**: `compare_db` (database round trip, used by `ingest_sql.py`).
- **Docs:** `claude/README.md` (pilot scope, decisions; plus the Toh-variant decision, `ingest_sql.py` and `design/toh-variant-works.md` in the docs list), `design/two-skill-design.md` and `design/glossary-import-plan.md` (glossary-row Word comments belong to the glossary import); `schema/comments-and-studio-write-path.md` merged with the 2026-12-10 project version (Test Reader as the local author, Word comment author lookup, `{pending}` tags); `rules/formatting-rules.md` I-REFLINK / I-LINK tags → `{pending}` as the ingest writes them.
- This changelog merged: the local entries of 2026-11-25 to 2026-12-03 and the project entries of 2026-11-25 (G-TRANS / G-ALT) and 2026-12-10 now appear in both copies.
- **Not yet changed for Toh-variant works:** `docx_ingest.py`, `preingest_docx.py`, `build_report.py` and `ingest_sql.py` (rules v3.3); to be done on the Toh 772 / 907 run.

## 2026-12-14: Toh-variant works (rules v3.3)

- **Decisions (Celso):** a work catalogued under several Tohs (first case: **Toh 772 / 907**) gets exactly three extra rules; passages are taken to be identical across the variants (differences explained in notes or comments, integrated by the digital editors after the ingest), so `passages.toh` stays null.
  1. **Toh list** under H1 *Canonical Reference*, in the form `Toh 772, Toh 907` (F-TOHLIST, fix). The Tohs must already be merged on the target work in **production** `works.toh` (`toh772,toh907`); otherwise **S-TOHVAR** (critical).
  2. **One source description per Toh**, one paragraph each; run-together descriptions are split automatically (F-SRCDESC). Missing, malformed or mismatched → C-SRCDESC (flag). At ingest each goes to its own Toh's work-level `folio_annotations` row.
  3. **Variant folio markers** `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (x = lowest Toh), standardised in pre-ingest (F-FOLIOVAR). Markers for only some variants → C-FOLIOVAR reminder on the first folio marker of the translation body; still approved for ingest. At ingest the folio `mention` carries the variant's `toh` and its folio in the variant's volume.
- **Interpretations confirmed by Celso:** variants ordered by Toh number; C-SRCDESC non-blocking (the affected Toh's source description is left as it is); an unassignable folio marker is critical under C-MARKUP. **Bampo markers** are left as they are, without a variant letter (short texts; the precedent Toh 145 / 847 has identical bampos in both versions).
- Docs: `design/toh-variant-works.md` (new, the specification), `rules/formatting-rules.md` → v3.3, `schema/template-mapping.md` → v3.3 (new section 2a), `skills/pre-ingest-analysis/SKILL.md` (new step 4; steps renumbered). Scripts not yet changed: to be updated on the Toh 772 / 907 run (local stack only).

## 2026-12-10: Blocker view v1.2 applied; Toh 60 batch clear

- **Applied by Jeff** in the Supabase SQL Editor (production): `sql/20261210_glossary_blockers_v1_2.sql`. The live view was read first and matched v1.1 exactly, so nothing was dropped.
- **v1.2 changes:**
  - rejected entries are excluded from `staging.glossary_promotion_blockers` (feedback item 13);
  - “approved_new entry has no authority yet” is no longer a blocker. It moved to a new info view, `staging.glossary_promotion_info` (rule G-NEWAUTH), so the blocker view keeps its contract (0 rows = ready) and the app's **Mark ready** works without an app change. This differs from the feedback doc, which kept G-NEWAUTH in the blocker view;
  - new G-NODEF branch: person and place entries need a definition (own, copied or standard); term and text may have none (item 4).
- **Toh 60 data fix:** Bo-Ltn *yan lag brgyad ldan* deleted from `term-50` (*eightfold path*) by hand (feedback item 5).
- **Result:** the Toh 60 batch returns 0 blockers. The 519 before were 516 new authorities + `place-55` (*Jambū River*, rejected: “Authority not resolved” and “No definition decision”) + the near-miss name. So promotion will create **516** new authorities (to confirm in preflight).
- `place-55` editor note (not promoted, so carried into the promotion report): the only occurrences of “Jambū River” are inside “Jambū River gold”, which already links to that entry; more detail on the river could go into the *Jambū River gold* definition.
- **Promotion plan** discussed: preflight → promote (authorities, classifications, names, glossaries, comments) → glossary-instance annotations → `glossary_edges` → reconciliation report → staging kept frozen as the audit trail. Open: production write authorization and path, whether Toh 60 passages are in production, existing Toh 60 glossary rows, meaning of “reindex” for edges.

## 2026-12-03: Titles added, never replaced

- Pilot checked in production by Celso: OK.
- **Decision (Celso):** the ingest only adds titles. Existing titles (placeholders included) are never replaced, even where they duplicate a type and language; digital editors deduplicate by hand. A title identical in type, language and content is not added twice. The source description is still always replaced.
- `scripts/ingest_sql.py` `titles_sql`: the UPDATE-or-INSERT for slot titles (and its "more than one title" exception) replaced by one conditional INSERT per title. Checked with `EXPLAIN` against production (planned, not run). Toh 60 is not re-run; its two replaced main titles are cleaned up by hand.
- **Deployment (Celso):** docs and scripts stay in the git-ignored `stage4-ingest/` folder; when ready, a separate branch and pull request for Grant to review and decide on integration with the studio plugin.

## 2026-12-02: Scope → Pilot ingest for Toh 60 (production)

- Local Toh 60 import reviewed and accepted by Celso. **Production writes approved for Toh 60** by Celso's supervisor: passages, passage annotations, bibliography, titles, source description, comments and pending links, by direct SQL.
- Production before the pilot (read-only, Studio MCP): no passages, no bibliography; titles present; `restriction` = false.
- **Decision (Celso):** Word comments on glossary rows are never written by the ingest; the glossary staging import (skill 3) writes them. Applies to all future imports. (Toh 60: Konchog Norbu's 7 glossary comments are deferred.)
- Docs: `claude/README.md` (scope, decisions), `design/two-skill-design.md`, `design/glossary-import-plan.md`.
- **Decision (Celso):** Word comment authors: look the author up in the target database (`user_profiles.full_name`, then `username`; exactly one match with an `auth.users` account); otherwise the Claude account, naming the author in the text.
- `scripts/ingest_sql.py` (local v4 kept as `ingest_sql.py.local-v4.bak`):
  - `--production`: needs a DSN for `ivwvvjgudwqwjbclvfjy`, an approved pilot work (`PILOT_WORKS`: Toh 60 only), and refuses `--replace` and `--allow-unresolved-folios`; local remains the default and refuses any other host;
  - comment author: Claude Digital Editor Agent (`97a09bad-…`) in production, Test Reader locally; every comment author is checked in `auth.users` before the insert;
  - Word comment author lookup as decided above;
  - Word comments in the glossary tables skipped and reported as `deferred_glossary` (Toh 60: 7 of 12 unresolved; 5 placed in passages);
  - `--sql-only`: write the SQL file without running it;
  - before running, the existing titles, work-level `folio_annotations` row(s), `works.restriction` and passage/bibliography counts are saved to `<out>.backup.<mode>.json`.
- **Production dry run (ROLLBACK), 2026-12-03**, run `run/toh60_prod_v1/`: OK, 0 problems. 2,880 passages, 8,725 annotations + 11 comment anchors, 30 bibliography rows, 11 comments (4 Claude flags, 6 pending links incl. the I-LINK to toh226, 1 Word comment under Konchog Norbu's account `033be266-…`), 7 glossary comments deferred. Titles 10 → 16; two existing main titles replaced (Bo-Ltn, Sa-Ltn); source description replaced. Rollback confirmed (production still 0 passages, 0 bibliography, 10 titles). Not committed.
- **Production COMMIT, 2026-12-03** (Celso), same run: OK, 0 problems. Verified in a fresh connection: 2,880 passages, 8,736 annotations (8,725 + 11 comment anchors), 30 bibliography rows, 16 titles, 11 comments, new source description. Pre-commit values in `run/toh60_prod_v1/toh60.ingest.backup.commit.json`. Draft TOC (`get_work_toc`) complete; the published TOC stays empty until the work is published.
- Not yet done for Toh 60: glossary (staging import, with its 7 deferred Word comments).

## 2026-11-25 (later): Template sample ingested as Toh 1000 (local)

- Sample `input/84000_Sample_text.docx` → seeded work `aaeaedc6-…` (Toh 727/745/1000). Pre-ingest: 0 critical, 0 changes, C-TITLE only; round trip OK. Committed: 90 passages, 156 annotations, 4 bibliography entries, 2 comments, 3 titles, source description, `works.restriction` = true. Run: `run/toh1000_v1/`.
- `scripts/ingest_sql.py`:
  - **multi-Toh works:** the work-level `folio_annotations` row (folio range, source description) is the one whose `toh` matches the ingested Toh, when the work has several;
  - **`works.restriction`** written from the Tantra checkbox;
  - **I-LINK:** a hyperlink to an 84000 passage (`read.84000-translate.org` / `read.84000.co` `/translation/tohN#xmlId`) also gets a comment, `tags = {pending}`, naming the target Toh and passage (the `link` annotation is kept). Toh 60 gains one (n.164 → toh226);
  - **bibliography:** placeholder headings (“Main Section [placeholder heading…]”) dropped, as in the passages;
  - **`--allow-unresolved-folios`** (test documents only): a folio/bampo marker with no folio becomes a `{claude, qa}` comment on the preceding word instead of refusing the ingest (sample 1.6 `[F.187.a]`; the seed has no vol. 90 folios);
  - title check: additional titles match on type + content (their language may be set in the editor afterwards).
- Checked against `schema/template-mapping.md`: headings h2–h10 and outline parents, body title, lists (`roman_numerals` / `numbers` + nested / `letters`), tables (intro and in a note), verse / Block / Block-Verse / Mantra-Block / Mantra-Block-Verse, trailer, bold / underline / small caps / emphasis, abbreviations, endnotes, colophon sub-headings, appendix after the bibliography: all as mapped.
- Not exercised by the sample: `<q>`, `<break>`, `<Reference Toh …>`, `<level N heading>`, Word comments, bampo markers, additional titles.
- Toh 60 regression (dry run with `--replace`): OK.

## 2026-11-25: Ingest writes titles, source description and comments (Toh 60, local)

- `scripts/docx_ingest.py`: Word comment ranges recorded as `word_comment` annotations (offsets per passage).
- `scripts/ingest_sql.py`:
  - titles: slot titles replace the work's title of the same type + language (or are added); additional titles added as `eft:otherTitle`, language NULL; placeholders ignored;
  - `folio_annotations.source_description` (`work_uuid` + `annotation_type` = `work`) replaced from Canonical Reference;
  - unresolved Word comments → `comments` + `comment` anchor on the first passage the range touches (resolved ones skipped); Claude flags tagged `claude` + class, other authors `word-comment` with the author named in the content;
  - `<Reference Toh N>` → pending-link comment, `tags = {pending}`, anchored on the preceding word;
  - `entity_type` = `passage` (singular, as in the app); author in the local sandbox: Test Reader `66666666-…` (Celso);
  - `--replace` also deletes the work's passage comments.
- Committed to the local database: 2,880 passages, 8,735 annotations (incl. 10 comment anchors), 30 bibliography rows, 12 titles, 10 comments. Run: `run/toh60_v4/`.
- Open: 7 unresolved Word comments on glossary entries (Konchog Norbu) have no passage to attach to; pre-existing titles not in the Word doc (`eft:otherTitle` Bo-Ltn, zh) are kept.

## 2026-11-25: Glossary term-cell rules G-TRANS and G-ALT (rules v3.2)

- **Decisions (Celso):** two critical glossary checks in pre-ingest, needed by the glossary staging import. They apply to every glossary table:
  - **G-TRANS:** the **Translation** cell (5th column) holds one term. Several terms separated by a comma or semicolon (`verse, stanza`) → critical comment. The editor either moves the extra term to **Alternatives** (if it qualifies under G-ALT) or adds a row for it with the definition `See “verse.”`. A comma inside a single term (e.g. a text title) is not a separator.
  - **G-ALT:** each **Alternatives** term (7th column; several allowed) must be etymologically related to the translation (`leapt` → `leap`, `leaped`; not `leap` → `jump`), repeat a term in the row's Sanskrit or Tibetan field, or reorder the translation's words (`asura lord` → `lord of asuras`; not `king of asuras`). Otherwise → critical comment: remove it and add a row with the definition `See “asura lord.”`. Reason: Alternatives are matching strings, so a distinct word must not link directly to the main term.
  - Other glossary issues stay in glossary staging and are not flagged in pre-ingest.
- **Implementation:** comments only, no tracked changes; one comment per cell listing every offending term. **Claude checks the rules during the analysis**; the scripts are not changed. The editor resolves the flags before ingest.
- **Consequence:** E4 (`translationMain` / `translationAlternative`) now follows from the columns: Translation → `translationMain`, each Alternative → `translationAlternative`. `See “…”` cross-reference rows are linked in staging (E6).
- Docs: `schema/glossary-conventions.md` (new G-TRANS / G-ALT sections, mapping table), `rules/formatting-rules.md` → v3.2 (critical table, staging E4 / E6, glossary notes, changelog), `skills/pre-ingest-analysis/SKILL.md` (new glossary step 3; steps renumbered).

## 2026-11-24 (late night): Glossary staging tables live in production

- **Decisions (Jeff):**
  - the glossary staging tables go in the **production** `staging` schema: an approved exception to read-only production, for these tables only;
  - **editors work in the staging tables directly**;
  - the file is **not** added to the `infra` repo migrations.
- **v1.1 of `sql/20261124_staging_glossary_tables.sql`:**
  - RLS like `public.glossaries`: 4 policies per table for `authenticated` (read `editor.read`; insert / update / delete `editor.edit`; batch delete `editor.admin`, since it cascades);
  - grants to `authenticated` and `service_role`, none to `anon`;
  - blocker view `security_invoker = true`;
  - decision audit triggers: `authority_decided_by` / `_at`, `definition_decided_by` / `_at`, `name_decided_by` / `_at` (new on `glossary_names`) set from `auth.uid()`; `updated_at` uses `clock_timestamp()`.
- **Tested** on scratch PostgreSQL 16: new `sql/test_staging_glossary_access.sql` (editor decision attributed to the editor; no batch delete without `editor.admin`; read-only user cannot write; no-permission user sees nothing; `anon` denied; admin delete cascades). Constraint tests still pass.
- **Applied** by Jeff in the Supabase SQL Editor (the notebook write timed out at the confirmation form, so nothing was applied that way).
- **Verified read-only:** 4 tables + view, RLS on, 16 policies as designed, 44 constraints, 13 indexes, both triggers, ACLs (`authenticated` / `service_role` only), `security_invoker=true`, all tables empty.
- Docs: `schema/glossary-staging.md` (status, audit, access, verification), `claude/README.md` (scope exception, skill 3 status, docs list).

## 2026-11-24 (night): Glossary import plan and staging tables

- **Plan:** `design/glossary-import-plan.md`. Jeff's six steps (staging table, Word processing, authority assignment, name validation, definition comparison, “use standard” with fallback), extended with:
  - normalisation;
  - name conflicts and near-misses;
  - a definition decision table;
  - provenance and approval for copied definitions;
  - a term-in-translation check;
  - review and comments;
  - transactional promotion and a QA report.
- **Production facts** (read-only):
  - only **288 of 37,386 authorities** have a standard definition, so the “use standard” fallback is the normal case;
  - 5,355 live `overrideWithStandard` rows show no definition;
  - `public.stg_glossaries` (empty, `glossaries` shape) and the `migration_glossaries*` tables already exist;
  - reusable DB functions: `create_glossary_entry`, `insert_name`, `find_name_uuid`, `get_authority_definition`;
  - a `staging` schema exists (holds `translation_memory` and temp tables).
- **Staging tables** (Jeff: “new glossary staging tables in the staging schema”): `sql/20261124_staging_glossary_tables.sql` creates `staging.glossary_batches`, `staging.glossary_entries` (one per Word row: authority and definition decisions), `staging.glossary_names` (one per name = future `glossaries` row), `staging.glossary_edges` and the view `staging.glossary_promotion_blockers`.
  - Same FK targets and controlled values as `public.glossaries`, with `authority_uuid` / `name_uuid` nullable until resolved.
  - Workflow rules enforced by constraints.
  - RLS on, `service_role` only. *(Superseded by v1.1: editor access.)*
  - Idempotent.
- **Tested** on a scratch PostgreSQL 16 with stubs (`sql/test_staging_glossary_tables.sql`):
  - applied twice;
  - blocker view correct on the Toh 60 `term-41` example (6 blockers → 1 after decisions);
  - 8 bad writes rejected;
  - batch delete cascades.
- **Not applied** to any real database at this point. *(Superseded: v1.1 applied to production by Jeff, see the entry above.)*
- Docs: `schema/glossary-staging.md` (new).

## 2026-11-24 (evening): Scope → local import testing

- **Scope changed by Celso** from read-only to *local import testing*: writes allowed to Celso's local Supabase test stack only (API `127.0.0.1:54321`, Postgres `:54322`; apps `api-graphql` `:3001`, `web-main` `:4200`). Production stays read-only.
- **Tooling:** local writes run from Claude Code on Celso's Mac, started in the `84000-apps` clone (its `.mcp.json` already points the Supabase MCP at `http://127.0.0.1:54321/mcp`). Cowork cannot reach the Mac's localhost (cloud workspace, and the device shell runs in a VM).
- Noted: the local seed holds only toh145, toh251 and toh90001; Toh 60 must be seeded (`refresh-seed.py --work toh60 --local`) or created before a test ingest. New open decision: local write path (direct SQL / `apply_passage_save` vs Studio `apply-work-edits` via a local `api-mcp`).
- Docs: `claude/README.md` (scope, decisions, open decisions, next steps, working notes).

## 2026-11-24 (later): Celso's answers on the template mapping (v3.1)

- **Lists:** Word's list format sets `list-item-style` on the `list` (not the items): bullets → `dots`, numbers → `numbers`, letters → `letters` (examples: Toh 3808 4.501, Toh 12 i.75, Toh 1-2 i.53). Sub-lists keep `{"nesting": k}` (a number, as in the data). Word's numbers are no longer written into the item text. `list-spacing` `horizontal` is the default.
- **Bold** → `span` `[{"text-style":"text-bold"}]` (Toh 1183 1.1.7); **underline** → `[{"text-style":"underline"}]` (Toh 354 n.18).
- **Source description** → `folio_annotations.source_description` on the row with the Toh and `annotation_type` = `work`; the Word text replaces the old-format value (Toh 60: `vol:42, ff.1r-168r(pp.1-335)`).
- **Confirmed:** title-slot language/type corrections; title placeholders ignored with one C-TITLE reminder; folio markers converted in the translation body only.
- Docs: `schema/template-mapping.md` (decided table; open questions reduced to 6), `rules/formatting-rules.md` v3.1, `schema/data-conventions.md` (lists, text-bold, `folio_annotations`).
- **Roman numerals:** Word Roman-numeral lists → `list-item-style` `roman_numerals` (Toh 4568-1 ap.).
- Source-description row matched on `work_uuid` + `annotation_type` = `work` (the `toh` column has no prefix).
- Scripts: `docx_ingest.py` (lists, bold), `build_report.py` (source-description target). Sample re-run: `findings/sample_inspection_v2.md` (same flags; lists `dots` / `numbers` + nested `numbers` / `letters`); validator and round trip OK.

## 2026-11-24: Template mapping and pre-ingest v3 (`84000_Sample_text.docx`)

Working session with Celso. Input: the standard 84000 template sample with Celso's 16 comments and the list of paragraph styles to map.

### Gap analysis (template vs v2 rules, schema and scripts)

| Template artifact | v2 status | v3 |
|---|---|---|
| Heading 1–9, heading levels | levels kept as `{level: n}`; no DB shape; sub-heading labels collided | `heading` `[{"heading-level":"h{n+1}"},{"heading-type":"section-title"}]`; unique working labels; DB label `""` |
| `<level N heading>` (beyond Heading 9) | flagged as unknown markup | N-HEADLEVEL at paragraph start; C-HEADTAG elsewhere |
| Verse | `line-group`, but lines joined by newline | lines joined by one space, line spans with trailing space (as in the data) |
| Block, Block-Verse, Mantra, Mantra-Block, Mantra-Block-Verse | **not handled** (plain paragraphs) | N-STYLE → `blockquote`, `indent`, verse |
| Trailer | handled in the translation only | all sections |
| Lists (bullet, numbered, nested) | one `list-item` per paragraph, no `list` | one passage: `list` > `list-item`, nested lists, Word numbers in the text |
| Tables (intro, endnote) | **skipped** | `table` > `table-body-row` > `table-body-header` / `table-body-data` |
| Small caps | span only | Unicode small capitals + span (as in the data) |
| Bold, underline | ignored | `span` bold / underline (proposed) |
| Hyperlinks (endnote link to Toh 83 1.4) | link dropped | `link` + I-LINK comment for markup |
| Body title (honorific + main) | kept as metadata only | `body-title` passage with two heading spans |
| The Translation header | missing | `translationHeader` passage |
| Appendix | **lost**: conversion stopped at Bibliography | ingested; Bibliography / Glossary skipped, not a stop |
| List of Titles, Additional Titles, Canonical Reference, Tantra checkbox | not parsed | `front` (titles, source description, restriction); C-TITLE, S-TOH |
| Front tables (team, categories, keywords) | ignored | ignored (per Celso) |
| Template boilerplate (TRANSLATOR, “[Please …]”) | not detected | C-TEMPLATE (critical) |
| Page breaks, Wingdings arrows | page break read as a line break; symbols lost | ignored / → Unicode |
| “Chapter N” without title | unrecognised | recognised |
| Glossary “use standard (definition)” variants | not recognised | recorded for staging (E5) |

Live data checked through Studio snapshots: Toh 307 (tables), Toh 287 and Toh 1-1 (lists, deep headings, internal links), Toh 138 (indent, mantra), Toh 287 (small caps).

### Docs

- **New:** `schema/template-mapping.md` (complete Word template → database mapping, with open questions); `findings/sample_inspection_v1.md` (the sample's run).
- `rules/formatting-rules.md` → v3 (new rules listed in its changelog).
- `schema/data-conventions.md`: list, table, link, internal-link, bold/underline (proposed) types; heading-level mapping; Appendix; `titles` table; API vs stored type names.
- `skills/pre-ingest-analysis/SKILL.md` → v3.

### Scripts (v3)

- `docx_ingest.py`: rewritten passage builder (structural spans for styles, lists, tables, headings); front matter; `db_type` / `db_label` / `role` / `srcs` fields; new findings.
- `preingest_docx.py`: converter findings carry their class; C-TEMPLATE; F-HEAD2 chapters only; F-LIST over all list paragraphs.
- `build_report.py`: structure-and-annotations and front-matter sections; hyperlink table; folio range check against the canonical reference.
- `glossary_parse.py`: standard-definition markers.
- `run_preingest.sh`: default version 3. Unchanged: `verify_roundtrip.py`, `accept_all.py`, `glossary_match.py`.

### Sample run (`84000_Sample_text.docx` as Toh 999)

- 94 passages, 157 annotations; 4 critical (3 C-TEMPLATE in the Acknowledgements, 1 C-HEADTAG for the `<level 10 heading>` example), 1 non-critical (C-TITLE), 0 tracked changes; 16/16 original comments kept; validator passed; round trip OK.
- Expected for a blank template. The `[F.111.a]` example lies outside the canonical range F.186.a–191.b (reported in *Checks*).

### To do

- Re-run Toh 60 with v3 (regression: verse content now space-joined; new C-STYLE flags possible).
- Celso to answer the open questions in `schema/template-mapping.md`.

## 2026-11-17: Pre-ingest v2 (Celso's review of `toh60_preingest_v1`)

All changes in this entry came from one working session with Celso. They cover three rounds of decisions, the v2 scripts, and the first v2 run on Toh 60.

### Decisions

**Round 1: answers to the open questions in `toh60_inspection_v1.md`**

| # | Decision |
|---|---|
| B1 | `<break>` stays in the document, unflagged. At ingest it is deleted and written as a `leading-space` point annotation on the following passage. |
| B2 | `<Reference Toh N [note]>` in the standard form stays in the document, unflagged. At ingest: check the target work's publication status, add a comment over the word before the tag, then delete the tag. Not published → tag `pending`, plus `target` (e.g. `toh3682`) and `text` (full tag content). Published (`1` / `1.a`) → no `pending` tag, plus the note “This text is published. Activate the link from the editor with a mention.” Malformed tags are critical. |
| B3 | `<q>…</q>` → `blockquote` span at ingest, tags deleted. Not flagged when well-formed. |
| B5 | Introduction `parent` follows the heading outline: `-introduction` under the H1, `-introduction-1`, `-introduction-2` after each H2, one `-n` segment per level (`-introduction-1-4` after the 4th H3 in the 1st H2 section). |
| B6 | `passages.toh` is filled only when a work has two distinct versions of a passage depending on the Toh variant (to be fine-tuned). Null for Toh 60. |
| E3–E6 | Deferred to a post-ingest glossary staging table: authority assignment, name checks, comparison with standard definitions, `definition_rend`, `translationMain` / `translationAlternative`, `glossary_edges`. |
| Sponsor | A sponsorship placeholder (`[Sponsored by XXXXX]`) is non-critical: a comment asks the digital editor to apply the sponsorship before publication. |
| Italics | Classified automatically; any doubt → emphasis. No italics flags. |
| Glossary | No glossary flags unless an obvious error or an ingest blocker. Pre-ingest checks structure only: seven columns; Heading 1 tables `terms`, `people`, `places`, `texts` (`texts` optional). The Chinese column may hold Pali if used consistently. |

**Round 2: corrections**

- A blank Tibetan cell in the glossary is valid (Sanskrit- or Chinese-only sources). Not flagged; rule G-NOWYLIE retired.
- Emphasis is stored as a `span` annotation with `[{"text-style":"emphasis"}]` (confirmed against existing data), not a separate `emph` type.

**Round 3: remaining open decisions**

- **Word comment authors:** mapped to a database account if the author can be found in the database; otherwise the comment is authored by the Claude account and includes the original author's name. An ambiguous match counts as not found.
- **`parent` in all sections:** every section follows the same heading-outline scheme as the Introduction.
- **Emphasis vs distinct:** treated as equivalent for now; `emphasis` is the default (it is what italics generate in the live editor). A semantic split may come in a later revision.

### Interpretations made while implementing (to confirm)

- Chapters keep their established `-chapter-N` id (sub-headings `-chapter-3-2`) rather than `-translation-1`, `-translation-2` ….
- Abbreviations use `-abbreviations` under the new scheme instead of the TEI-legacy `-notes` / `-notes-1` seen on Toh 138.
- Malformed `<q>` (unpaired, nested, never closed), malformed `<Reference …>`, unknown `<…>` tags, and a Chinese column mixing Chinese and Pali are **critical**: ingest cannot convert them correctly.
- C-MARKUP covers only unknown angle-bracket tags and malformed `[F…]` / `[B…]` milestones. Ordinary editorial square brackets are not flagged.
- The reference-link comment sits on the word without surrounding punctuation (“3862”, not “3862)”).
- When a reference tag is deleted, the space before it goes too.
- A reference whose Toh has no `works` row is treated as not published, with a note to check the Toh number.
- The “places” listed twice in the glossary heading decision was read as terms / people / places / texts.

### Rule catalogue (`rules/formatting-rules.md` → v2)

- **New classes:** *ingest comment* (database comment created at ingest) and *staging* (validated post-ingest).
- **Added:** C-SPONSOR (non-critical), C-QUOTE, C-MARKUP, G-STRUCT (critical), N-QUOTE, N-BREAK, N-REF, N-ITALIC (normalise), I-REFLINK (ingest comment).
- **Changed:** C-REF now covers malformed tags only; C-PLACEHOLDER excludes sponsorship (`XXX…`, `[TK]`, `{TK…}`); O-TITLE considers all italic capitalised forms.
- **Retired:** C-BREAK, C-ITALIC, G-NOWYLIE.
- **Moved to post-ingest staging:** G-AMBIG, G-NEW, G-PROBABLE, G-DUP, G-XTYPE, G-NODEF, G-SKT, O-SKT.
- Changelog section added to the catalogue.

### Docs updated

- `skills/pre-ingest-analysis/SKILL.md` → v2: “keep flags few”; glossary structure check only; no authority matching or glossary review CSV; driver usage; round-trip step; report sections.
- `design/two-skill-design.md`: Celso's decisions table; ingest conversions; skill 3 (glossary staging validation) added; critical-flag list revised; Word comment author lookup; v2 status.
- `schema/data-conventions.md`: heading-outline `parent` scheme for all sections, with examples; `passages.toh` rule; `emphasis` default and `distinct` equivalent; `blockquote`, `leading-space` and `<Reference Toh …>` conversions.
- `schema/passages-and-annotations.md`: `toh` and `parent` notes; inline tags removed before offsets are computed.
- `schema/glossary-conventions.md`: where glossary validation happens; pre-ingest structure check; blank Tibetan valid; Chinese/Pali column; matching algorithm moved to staging.
- `schema/comments-and-studio-write-path.md`: Claude account as comment author; pending-link and sponsorship comments; italics review comments superseded.
- `claude/README.md`: decisions, open decisions, status, next steps and docs list.

### Scripts (v2)

- `docx_ingest.py`: `--work-xmlid` argument; heading-outline `parent` and header `xmlId`s; `toh` null; `<q>` → `blockquote`, `<break>` → `leading-space` on the next passage, standard `<Reference Toh …>` → `reflink` record (tag removed, anchor on the preceding word); markup findings (C-QUOTE, C-REF, C-MARKUP); italics: confident English emphasis and any doubt → `emphasis`, no review items or comments.
- `glossary_parse.py`: structure check (G-STRUCT): seven columns and cells, table headings, Chinese/Pali consistency; records reference tags in definitions; no longer reports a missing Tibetan cell.
- `preingest_docx.py`: no glossary matches input; removed O-SKT, C-BREAK, C-ITALIC and all glossary content flags; added C-SPONSOR, C-PLACEHOLDER (non-sponsor), C-QUOTE / C-REF / C-MARKUP and G-STRUCT flags.
- `build_report.py`: v2 layout: critical flags, changes, context flags, *Converted at ingest* (with a reference-tag table), glossary structure, open questions, computed checks.
- `run_preingest.sh`: new arguments (work xmlId, version); runs validation, round trip and report.
- `verify_roundtrip.py` (new): accept all → re-convert → identical labels, text differences explained by the logged changes, original comments kept.
- Unchanged: `accept_all.py`; `glossary_match.py` (kept for the staging step).

### Toh 60 run: `toh60_preingest_v2.docx`

- **Source:** the same as v1 (sha256 `2505d23a9c96448b…`).
- **Result:**
  - 0 critical flags (v1: 66)
  - 96 tracked changes (v1: 97)
  - 25 comments (v1: 169 non-critical)
  - all 8 original comments kept
- **Checks:** passed the Word-format validator; round trip OK (2877 identical labels; 22 text differences, all explained); folios continuous F.1.b → F.168.a; 182 endnotes, all referenced.
- **Report:** `findings/toh60_inspection_v2.md`. The v1 report is kept as superseded.
