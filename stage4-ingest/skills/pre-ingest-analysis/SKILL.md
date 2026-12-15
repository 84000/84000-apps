---
name: pre-ingest-analysis
description: Vet an 84000 translator's Word document before database ingest. Produces an inspection report and an updated .docx with Claude's formatting fixes as tracked changes and context issues as comments. Use when an editor asks to inspect, vet or prepare a translation .docx for ingest.
---

# Pre-ingest analysis (v3, 2026-11-24; glossary rules v3.2, 2026-11-25; Toh-variant works v3.3, 2026-12-14)

**Policy:** flag, don't correct, context issues. Obvious errors may be corrected, and every correction is also flagged. The updated .docx is the basis for ingest. **Never write to the database.** This skill only reads it.

**Keep flags few.** Flag only what an editor must act on. Markup and styles the ingest converts deterministically (`<q>…</q>`, `<break>`, well-formed `<Reference Toh …>`, paragraph styles, lists, tables) and italics are **not** flagged. Glossary content is **not** validated here (that happens post-ingest in the staging tables), except the two term-cell rules the staging import depends on: **G-TRANS** and **G-ALT**.

## Inputs
- The translator's .docx (84000 template).
- The Toh number. Resolve the target `works` row (uuid, xmlId, `toh`) read-only. For a work under several Tohs (e.g. Toh 772 / 907), pass the Tohs as they will be listed (`toh772,toh907`) and read production `works.toh` and the work-level `folio_annotations` rows (one per Toh).

## Outputs
1. `toh<N>_preingest_v<k>.docx`. It contains:
   - all original comments, kept;
   - Claude's fixes as tracked changes by **Claude Digital Editor Agent**;
   - Claude's flags as comments prefixed `[Claude · <kind|CRITICAL> · <RULE>]`.
2. `toh<N>_inspection_v<k>.md`, in this order: summary → **critical flags** → change list → context flags → converted at ingest (no action) → **structure and annotations** → **front matter** → glossary structure → open questions → checks.

For a Toh-variant work, `<N>` joins the Tohs (`toh772-907`).

## Run

```
run_preingest.sh <input.docx> <toh> <work-xmlId> <workdir> <docx-skill-scripts-dir> [version] [work-meta.json]
# e.g. run_preingest.sh Toh60.docx toh60 UT22084-042-001 ./run /mnt/skills/public/docx/scripts 3
# Toh-variant work: <toh> = production works.toh; work-meta.json = each Toh's work-level folio range (read-only)
#   run_preingest.sh Toh772,907.docx toh772,toh907 UT22084-096-021 ./run /mnt/skills/public/docx/scripts 1 work_meta.json
#   work_meta.json: {"folios": {"toh772": {"volume": 96, "start": "105.b", "end": "111.b"}, "toh907": {…}}}
```

Files are labelled `toh772-907_…`. If the source already holds tracked changes by someone else, they are kept in the output as they are; the analysis reads an accepted copy and the report lists them (*Checks*), to be accepted or rejected with Claude's changes.

Copy the .docx into its own folder first; the driver runs every Python step with `python3 -I`.

## Steps (what the driver does)
1. `docx_ingest.py` (v3) → draft passages (`db_type`, `db_label`, source paragraphs, outline `parent`s, `toh` null), front matter (titles, canonical reference, restriction), findings, warnings. Applies the template mapping in `schema/template-mapping.md`: headings → `heading` h{n+1}; Verse / Block / Block-Verse / Mantra / Mantra-Block / Mantra-Block-Verse / Trailer → block annotations; lists → `list` / `list-item`; tables → `table` / rows / cells; small caps, bold, underline, hyperlinks; `<q>`, `<break>`, `<Reference Toh …>` as in v2; italics classified silently (N-ITALIC). Findings: C-QUOTE, C-REF, C-MARKUP, C-HEADTAG, S-HEAD1, S-TOH (critical); C-STYLE, C-TITLE (non-critical).
2. `glossary_parse.py` → rows + **structure check** (G-STRUCT); records standard-definition markers for staging. **No authority lookup.**
3. **Glossary term cells (v3.2)**, in every glossary table (`schema/glossary-conventions.md`):
   - **G-TRANS:** a Translation cell (5th column) with more than one term separated by a comma or semicolon → critical comment: move the extra term to Alternatives, or add a row for it with the definition `See “<main term>.”`. A comma inside a single term (e.g. a text title) is not a separator.
   - **G-ALT:** each Alternatives term (7th column) must be etymologically related to the translation, a repetition of the row's Sanskrit or Tibetan, or a word-order change of the translation. Claude judges each term. A term that does not qualify → critical comment: remove it and add a row for it with the definition `See “<main term>.”`.
   - One comment per cell, listing every offending term. No tracked change.
   - **Claude** runs this step (no script): it reads the parsed rows from step 2 and adds the comments with the other flags in step 5. The editor resolves them.
4. **Toh-variant works (v3.3)**, only when the Canonical Reference lists more than one Toh or `works.toh` holds more than one (spec: `design/toh-variant-works.md`). Variants are ordered by Toh number and lettered x, y, z. These are the only extra checks:
   - **Toh list:** rewrite to `Toh 772, Toh 907` if in another form (F-TOHLIST, fix). Compare with **production** `works.toh`: if the Tohs are not all merged on the target work → **S-TOHVAR** (critical).
   - **Source descriptions:** one paragraph per Toh; split run-together descriptions with a tracked paragraph break (F-SRCDESC, always). Missing, malformed, or volume/folios not matching that Toh's work-level `folio_annotations` row → C-SRCDESC (flag).
   - **Folio markers** (translation body): standardise to `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (F-FOLIOVAR, fix); a marker that cannot be assigned to a variant → C-MARKUP (critical). Markers for only some variants → one C-FOLIOVAR comment on the first folio marker of the translation body, reminding the digital editor to add the others (after the ingest, or in the document); the work stays approved for ingest.
   - Report: the Toh list beside local and production `works.toh` in *Front matter*; folio continuity and range **per variant** in *Checks*.
5. Unpack the .docx (`zipfile.extractall`) → docx skill `merge_runs.py`.
6. `preingest_docx.py` applies the rules in `rules/formatting-rules.md`: tracked changes (formatting fixes, incl. the mechanical glossary fixes; O-TITLE; F-TOHLIST, F-SRCDESC, F-FOLIOVAR), comments (converter findings; C-SPONSOR, C-STANZA, C-VERSE, C-CITE, C-SRCDESC, C-FOLIOVAR; critical C-PLACEHOLDER, C-TEMPLATE, G-STRUCT, G-TRANS, G-ALT, S-TOHVAR), log.
7. Zip, then docx skill `office/validate.py --original <src> --author "Claude Digital Editor Agent"`. It must pass.
8. `verify_roundtrip.py`: accept all changes (`accept_all.py`), re-convert, require identical passage labels, every text difference reproduced by the logged changes, every original comment present.
9. `build_report.py` → the inspection report.

Afterwards: check that Claude's comments anchor on the intended paragraphs (LibreOffice's PDF export does not show comments; list the anchors from the XML).

## Rules
See `rules/formatting-rules.md` (v3.3), `schema/template-mapping.md`, `schema/glossary-conventions.md` and, for works under several Tohs, `design/toh-variant-works.md`. Classes: fix · fix+flag · flag · critical · normalise · ingest comment · staging.

## Never
- Change text for a context issue.
- Delete or edit an original comment.
- Put comment markers inside endnotes. Anchor on the body reference mark instead.
- Regenerate the document. Always edit the XML in place.
- Flag italics, well-formed `<q>`/`<break>`/`<Reference Toh …>` tags, mapped paragraph styles, lists, tables, blank Tibetan cells, or glossary authority, name or definition questions (only G-STRUCT, G-TRANS and G-ALT are checked in the glossary).
- Flag differences in content between Toh variants: the translator explains them in notes or comments, and the digital editors integrate them after the ingest.
