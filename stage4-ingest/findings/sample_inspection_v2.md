# 84000_Sample_text.docx (template sample, run as Toh 999): pre-ingest inspection report (v2)

- **Source:** `toh999.docx` (sha256 `228b0950ed230a8c…`)
- **Updated document:** `toh999_preingest_v2.docx` (sha256 `6920069a68936b39…`). This is the basis for ingest.
- **Run:** 2026-11-24 14:29 UTC · pre-ingest skill v3 · rules: `rules/formatting-rules.md` v3 · mapping: `schema/template-mapping.md`
- **Author of changes and comments in the updated document:** Claude Digital Editor Agent

## Summary

| | Count |
|---|---|
| **Critical flags (block ingest)** | **4** |
| Changes made by Claude (tracked) | 0 |
| … of which obvious-error corrections (also flagged) | 0 |
| Non-critical flags (comments) | 1 |
| Original Word comments | 16 (Celso Wilkinson: 16); all preserved |
| Passages (draft) / annotations | 94 / 157 |
| Glossary rows (terms / people / places / texts) | 2 / 3 / 1 / 0 |

**How to use the updated document:** open it in Word with *Track Changes* visible.
- **Accept or reject** each of Claude's tracked changes.
- **Resolve** every comment marked `CRITICAL` (mark it *Resolved/Done* once decided).
- Non-critical comments may stay open; they become database comments at ingest.
- Ingest refuses a document with unresolved tracked changes or unresolved critical comments.

## 1. Critical flags: must be resolved before ingest

| # | Rule | Location | Issue |
|---|---|---|---|
| 1 | `C-HEADTAG` Misplaced `<level N heading>` tag | 2.2 | “<level 10 heading>” must start its own paragraph, followed by the heading text (it sets a heading level beyond Heading 9). |
| 2 | `C-TEMPLATE` Template text left in the document | ac.1 | Template text left in the document: “[Please use one of the following templates as appropriate. Leave the sponsorship placeholder at the end]”. Replace it with the real text or delete the paragraph. |
| 3 | `C-TEMPLATE` Template text left in the document | ac.2 | Template text left in the document: “Acknowledgement template”. Replace it with the real text or delete the paragraph. |
| 4 | `C-TEMPLATE` Template text left in the document | ac.4 | Template text left in the document: “COPYEDITOR”, “EDITOR”, “TECHNICAL EDITOR”, “TRANSLATOR”. Replace it with the real text or delete the paragraph. |

## 2. Changes made by Claude (tracked changes in the updated document)

None.

## 3. Context flags (comments; do not block ingest)

### `C-TITLE`: Title fields still hold template placeholders (1)

| Location | Comment |
|---|---|
| List of Titles | Title fields still hold the template placeholder and will not be imported: Main Title Tibetan Wylie, Main Title Tibetan, Main Title English, Main Title Sanskrit, Long Title Tibetan, Long Title Tibetan Wylie, Long Title English, Long Title Sanskrit, Chinese Title. |

## 4. Converted automatically at ingest (no action needed)

| Markup | Count | At ingest |
|---|---|---|
| `<q>…</q>` | 0 | tags removed; `blockquote` span |
| `<break>` | 0 | removed; `leading-space` on the following passage |
| `<Reference Toh …>` in passages | 0 | tag removed; pending-link comment over the preceding word (publication status checked at ingest) |
| `<Reference Toh …>` in glossary definitions | 0 | handled in the glossary staging step |
| Hyperlinks | 1 (n.3) | `link` span with the URL; links to 84000 passages get an I-LINK comment for markup |
| Italics | 8 | classified automatically; 2 uncertain → `span` `[{"text-style":"emphasis"}]` |

**Hyperlinks**

| Location | Link text | URL | At ingest |
|---|---|---|---|
| n.3 | “Toh 83 1.4” | https://read.84000-translate.org/translation/toh83#UT22084-044-003-14 | `link`; I-LINK comment: 84000 passage `UT22084-044-003-14` in `toh83`, markup converts it to a dynamic internal link |

## 5. Structure and annotations (draft payload)

How the document maps to `passages` and `passage_annotations` (rules: `schema/template-mapping.md`).

| Passage type | Count |
|---|---|
| `summaryHeader` | 1 |
| `summary` | 1 |
| `acknowledgmentHeader` | 1 |
| `acknowledgment` | 4 |
| `introductionHeader` | 1 |
| `introduction` | 18 |
| `translationHeader` | 4 |
| `translation` | 35 |
| `colophonHeader` | 1 |
| `colophon` | 6 |
| `abbreviationsHeader` | 1 |
| `abbreviations` | 13 |
| `appendixHeader` | 1 |
| `appendix` | 2 |
| `endnotesHeader` | 1 |
| `endnotes` | 4 |

| Group | Annotations |
|---|---|
| Headings and blocks | `heading` 27, `paragraph` 1, `line-group` 4, `line` 16, `blockquote` 6, `indent` 2, `trailer` 1 |
| Lists | `list` 4, `list-item` 13 |
| Tables | `table` 2, `table-body-row` 8, `table-body-header` 6, `table-body-data` 18 |
| Abbreviations | `abbreviation` 11, `has-abbreviation` 11 |
| Inline | `span` 21, `link` 1 |
| Points (resolved at ingest) | `endnote_link` 4, `folio` 1 |

- Heading levels: h2 ×9, h3 ×9, h4 ×3, h5 ×1, h6 ×1, h7 ×1, h8 ×1, h9 ×1, h10 ×1.
- Styled blocks: line-group ×2; indent + blockquote ×1; indent + blockquote + line-group ×1; blockquote ×3; blockquote + line-group ×1; trailer ×1.
- Spans: `[{"text-style": "text-bold"}]` ×8; `[{"text-style": "emphasis"}]` ×8; `[{"text-style": "underline"}]` ×3; `[{"text-style": "small-caps"}]` ×2.

## 6. Front matter (titles and work metadata)

| Field | Value | Target |
|---|---|---|
| Main Title Tibetan Wylie | (template placeholder: not imported) | — |
| Main Title Tibetan | (template placeholder: not imported) | — |
| Main Title English | (template placeholder: not imported) | — |
| Main Title Sanskrit | (template placeholder: not imported) | — |
| Long Title Tibetan | (template placeholder: not imported) | — |
| Long Title Tibetan Wylie | (template placeholder: not imported) | — |
| Long Title English | (template placeholder: not imported) | — |
| Long Title Sanskrit | (template placeholder: not imported) | — |
| Chinese Title | (template placeholder: not imported) | — |
| Canonical reference | toh999 | checked against the target work |
| Source description | Degé Kangyur, vol. 90 (rgyud, pha), folios 186.a–191.b | `folio_annotations.source_description` (row: this Toh, `annotation_type` = work); replaces the current value |
| Tantra warning | checked | `works.restriction` = true |

## 7. Glossary (structure only; content is validated post-ingest in staging)

- Tables present: terms, people, places, texts.
- Seven columns in every table: yes.
- Chinese column: empty.
- Rows without Tibetan: 0 (valid: Sanskrit- or Chinese-only sources; not flagged).
- Standard-definition markers (for staging): 2 rows use the standard definition only, 1 add it after their own text (“+ use standard definition”).

## 8. Open questions for the digital editor

See *Open questions* in `schema/template-mapping.md`.

## 9. Checks

- Folio markers: 1 sides, F.111.a → F.111.a, continuous (no gaps or reversals).
- Folio range in the canonical reference: F.186.a–F.191.b; **1 marker(s) outside it** (F.111.a): check before ingest.
- Endnotes: 4 notes, all referenced.
- No pre-existing tracked changes in the source document.
- Round trip: after accepting all of Claude's changes the document converts with identical passage labels (94); 0 text differences, all matching a logged change.
- Original Word comments: 16 of 16 preserved.
