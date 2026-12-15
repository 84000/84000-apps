# Toh 772-907: pre-ingest inspection report (v1)

- **Source:** `toh772-907.docx` (sha256 `4b556ef9e78ba6ca…`)
- **Updated document:** `toh772-907_preingest_v1.docx` (sha256 `ed17544575c68508…`). This is the basis for ingest.
- **Run:** 2026-12-14 16:40 UTC · pre-ingest skill v3 · rules: `rules/formatting-rules.md` v3.3 · mapping: `schema/template-mapping.md`
- **Author of changes and comments in the updated document:** Claude Digital Editor Agent

## Summary

| | Count |
|---|---|
| **Critical flags (block ingest)** | **2** |
| Changes made by Claude (tracked) | 2 |
| … of which obvious-error corrections (also flagged) | 0 |
| Non-critical flags (comments) | 4 |
| Original Word comments | 0 (none); all preserved |
| Passages (draft) / annotations | 150 / 287 |
| Glossary rows (terms / people / places / texts) | 71 / 31 / 4 / 0 |

**How to use the updated document:** open it in Word with *Track Changes* visible.
- **Accept or reject** each of Claude's tracked changes.
- **Resolve** every comment marked `CRITICAL` (mark it *Resolved/Done* once decided).
- Non-critical comments may stay open; they become database comments at ingest.
- Ingest refuses a document with unresolved tracked changes or unresolved critical comments.

## 1. Critical flags: must be resolved before ingest

| # | Rule | Location | Issue |
|---|---|---|---|
| 1 | `C-MARKUP` Unknown markup | n.16 | Unknown markup “<MARKUP link to milestone beginning “May no harm come from gods”>”: no conversion rule. |
| 2 | `C-TEMPLATE` Template text left in the document | ac.2 | Template text left in the document: “TECHNICAL EDITOR”. Replace it with the real text or delete the paragraph. |

## 2. Changes made by Claude (tracked changes in the updated document)

Formatting fixes are mechanical. Obvious-error corrections are also flagged with a comment.

| Rule | What | Count |
|---|---|---|
| `F-SRCDESC` | One source description per paragraph | 1 |
| `F-CELLBREAK` | Term split across paragraphs in a glossary cell | 1 |

**Change list**

| # | Rule | Location | Before | After |
|---|---|---|---|---|
| 1 | `F-SRCDESC` | Canonical Reference | Degé Kangyur, vol. 96 (rgyud, wa), folios 105.b–111.b Degé Kangyur, vol. 101 (gzungs, e), folios 233.a–239.a | Degé Kangyur, vol. 96 (rgyud, wa), folios 105.b–111.b ¶ Degé Kangyur, vol. 101 (gzungs, e), folios 233.a–239.a |
| 2 | `F-CELLBREAK` | person-27 | lha’i rgyal po, \| lha’i dbang po \|  | lha’i rgyal po, lha’i dbang po |

## 3. Context flags (comments; do not block ingest)

### `C-SPONSOR`: Sponsorship placeholder (apply before publication) (1)

| Location | Comment |
|---|---|
| ac.3 | Sponsorship placeholder. Sponsors may be confirmed shortly before publication: the digital editor applies the sponsorship text before publication. (“[Sponsored by XXXXX]”) |

### `C-STANZA`: Stanza not 4 lines (3)

| Location | Comment |
|---|---|
| 1.13 | Stanza has 2 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 1.14 | Stanza has 2 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 1.15 | Stanza has 2 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |

## 4. Converted automatically at ingest (no action needed)

| Markup | Count | At ingest |
|---|---|---|
| `<q>…</q>` | 0 | tags removed; `blockquote` span |
| `<break>` | 1 (before 1.2) | removed; `leading-space` on the following passage |
| `<Reference Toh …>` in passages | 0 | tag removed; pending-link comment over the preceding word (publication status checked at ingest) |
| `<Reference Toh …>` in glossary definitions | 0 | handled in the glossary staging step |
| Hyperlinks | 1 (i.1) | `link` span with the URL; links to 84000 passages get an I-LINK comment for markup |
| Italics | 143 | classified automatically; 41 uncertain → `span` `[{"text-style":"emphasis"}]` |

**Hyperlinks**

| Location | Link text | URL | At ingest |
|---|---|---|---|
| i.1 | “The Root Manual of the Rites of Mañjuśrī” | https://84000.co/translation/toh543 | `link` |

## 5. Structure and annotations (draft payload)

How the document maps to `passages` and `passage_annotations` (rules: `schema/template-mapping.md`).

| Passage type | Count |
|---|---|
| `summaryHeader` | 1 |
| `summary` | 1 |
| `acknowledgmentHeader` | 1 |
| `acknowledgment` | 3 |
| `introductionHeader` | 1 |
| `introduction` | 5 |
| `translationHeader` | 1 |
| `translation` | 83 |
| `colophonHeader` | 1 |
| `colophon` | 1 |
| `endnotesHeader` | 1 |
| `endnotes` | 51 |

| Group | Annotations |
|---|---|
| Headings and blocks | `heading` 8, `line-group` 3, `line` 6, `blockquote` 22, `indent` 22, `trailer` 1 |
| Lists |  |
| Tables |  |
| Abbreviations |  |
| Inline | `span` 143, `inline-title` 3, `link` 1 |
| Points (resolved at ingest) | `endnote_link` 51, `folio` 26, `leading-space` 1 |

- Heading levels: h2 ×7, h3 ×1.
- Styled blocks: indent + blockquote ×22; line-group ×3; trailer ×1.
- Spans: `[{"text-style": "text-bold"}]` ×1; `[{"text-style": "foreign"}, {"lang": "Sa-Ltn"}]` ×81; `[{"text-style": "small-caps"}]` ×2; `[{"text-style": "emphasis"}]` ×41; `[{"text-style": "foreign"}, {"lang": "Bo-Ltn"}]` ×18.

## 6. Front matter (titles and work metadata)

| Field | Value | Target |
|---|---|---|
| Main Title Tibetan Wylie | me kha la zhes bya ba’i gzungs | titles: `eft:mainTitle`, `Bo-Ltn` |
| Main Title Tibetan | མེ་ཁ་ལ་ཞེས་བྱ་བའི་གཟུངས། | titles: `eft:mainTitle`, `bo` |
| Main Title English | The Girdle Dhāraṇī | titles: `eft:mainTitle`, `en` |
| Main Title Sanskrit | Mekhalānāmadhāraṇī | titles: `eft:mainTitle`, `Sa-Ltn` |
| Long Title Tibetan | འཕགས་པ་མེ་ཁ་ལ་ཞེས་བྱ་བའི་གཟུངས། | titles: `eft:longTitle`, `bo` |
| Long Title Tibetan Wylie | ’phags pa me kha la zhes bya ba’i gzungs | titles: `eft:longTitle`, `Bo-Ltn` |
| Long Title English | The Noble Girdle Dhāraṇī | titles: `eft:longTitle`, `en` |
| Long Title Sanskrit | Āryamekhalānāmadhāraṇī | titles: `eft:longTitle`, `Sa-Ltn` |
| Chinese Title | 寶帶陀羅尼經 | titles: `eft:otherTitle`, `zh` |
| Canonical reference (Toh list) | Toh 772, Toh 907 | Toh-variant work: toh772, toh907; production `works.toh` = toh772,toh907 (merged: OK) |
| Variant letters | [Fx…] = Toh 772, [Fy…] = Toh 907 | folio markers |
| Source description (Toh 772) | Degé Kangyur, vol. 96 (rgyud, wa), folios 105.b–111.b | `folio_annotations.source_description`, row `toh` = 772 (`annotation_type` = work); replaces the current value |
| Source description (Toh 907) | Degé Kangyur, vol. 101 (gzungs, e), folios 233.a–239.a | `folio_annotations.source_description`, row `toh` = 907 (`annotation_type` = work); replaces the current value |
| Tantra warning | not checked | `works.restriction` = false |

## 7. Glossary (structure only; content is validated post-ingest in staging)

- Tables present: terms, people, places (texts omitted or empty: allowed).
- Seven columns in every table: yes.
- Chinese column: empty.
- Rows without Tibetan: 0 (valid: Sanskrit- or Chinese-only sources; not flagged).
- Standard-definition markers (for staging): 45 rows use the standard definition only, 0 add it after their own text (“+ use standard definition”).

## 8. Open questions for the digital editor

See *Open questions* in `schema/template-mapping.md`.

## 9. Checks

- Folio markers [Fx…] (Toh 772): 13 sides, F.105.b → F.111.b, continuous (no gaps or reversals).
  Range in the canonical reference: F.105.b–F.111.b; all markers inside it.
- Folio markers [Fy…] (Toh 907): 13 sides, F.233.a → F.239.a, continuous (no gaps or reversals).
  Range in the canonical reference: F.233.a–F.239.a; all markers inside it.
- Endnotes: 51 notes, all referenced.
- **Tracked changes already in the source document** (not Claude's; kept as they are, accept or reject them in Word with Claude's changes; the analysis read the document with them accepted): 1 × ins by Editor, 2026-10-20.
- Round trip: after accepting all of Claude's changes the document converts with identical passage labels (150); 0 text differences, all matching a logged change; front matter: OK.
- Original Word comments: 0 of 0 preserved.
