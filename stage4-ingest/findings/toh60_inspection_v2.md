# Toh 60: pre-ingest inspection report (v2)

- **Source:** `toh60.docx` (sha256 `2505d23a9c96448b…`)
- **Updated document:** `toh60_preingest_v2.docx` (sha256 `c5ddea89701b7a02…`). This is the basis for ingest.
- **Run:** 2026-11-17 19:08 UTC · pre-ingest skill v2 · rules: `rules/formatting-rules.md` v2
- **Author of changes and comments in the updated document:** Claude Digital Editor Agent

## Summary

| | Count |
|---|---|
| **Critical flags (block ingest)** | **0** |
| Changes made by Claude (tracked) | 96 |
| … of which obvious-error corrections (also flagged) | 2 |
| Non-critical flags (comments) | 25 |
| Original Word comments | 8 (Konchog Norbu: 8); all preserved |
| Passages (draft) / annotations | 2877 / 10023 |
| Glossary rows (terms / people / places / texts) | 266 / 543 / 53 / 0 |

**How to use the updated document:** open it in Word with *Track Changes* visible.
- **Accept or reject** each of Claude's tracked changes.
- **Resolve** every comment marked `CRITICAL` (mark it *Resolved/Done* once decided).
- Non-critical comments may stay open; they become database comments at ingest.
- Ingest refuses a document with unresolved tracked changes or unresolved critical comments.

## 1. Critical flags: must be resolved before ingest

**None.** Nothing in this document blocks ingest once the tracked changes are accepted or rejected.

## 2. Changes made by Claude (tracked changes in the updated document)

Formatting fixes are mechanical. Obvious-error corrections are also flagged with a comment.

| Rule | What | Count |
|---|---|---|
| `F-HEAD2` | Chapter heading without Heading 2 style | 24 |
| `F-LIST` | List item without List Paragraph style | 3 |
| `F-INVIS` | Invisible character (BOM / zero-width) | 56 |
| `F-FOLIO` | Malformed folio marker | 1 |
| `F-APOS` | Straight apostrophe | 4 |
| `F-CELLBREAK` | Term split across paragraphs in a glossary cell | 2 |
| `F-STDDEF` | “Standard definition” without period | 2 |
| `F-SPACE` | Missing space between words | 1 |
| `F-TRAILCOMMA` | Trailing comma in Wylie | 1 |
| `O-TITLE` | Misspelled title (differs only by diacritics from its other occurrences) | 2 |

**Change list**

| # | Rule | Location | Before | After |
|---|---|---|---|---|
| 1 | `F-HEAD2` | heading 1 | (no style) | Heading2 |
| 2 | `F-HEAD2` | heading 2 | (no style) | Heading2 |
| 3 | `F-HEAD2` | heading 4 | (no style) | Heading2 |
| 4 | `F-HEAD2` | heading 5 | (no style) | Heading2 |
| 5 | `F-HEAD2` | heading 6 | (no style) | Heading2 |
| 6 | `F-HEAD2` | heading 9 | (no style) | Heading2 |
| 7 | `F-HEAD2` | heading 10 | (no style) | Heading2 |
| 8 | `F-HEAD2` | heading 11 | (no style) | Heading2 |
| 9 | `F-HEAD2` | heading 12 | (no style) | Heading2 |
| 10 | `F-HEAD2` | heading 13 | (no style) | Heading2 |
| 11 | `F-HEAD2` | heading 14 | (no style) | Heading2 |
| 12 | `F-HEAD2` | heading 15 | (no style) | Heading2 |
| 13 | `F-HEAD2` | heading 16 | (no style) | Heading2 |
| 14 | `F-HEAD2` | heading 17 | (no style) | Heading2 |
| 15 | `F-HEAD2` | heading 18 | (no style) | Heading2 |
| 16 | `F-HEAD2` | heading 19 | (no style) | Heading2 |
| 17 | `F-HEAD2` | heading 20 | (no style) | Heading2 |
| 18 | `F-HEAD2` | heading 21 | (no style) | Heading2 |
| 19 | `F-HEAD2` | heading 22 | (no style) | Heading2 |
| 20 | `F-HEAD2` | heading 23 | (no style) | Heading2 |
| 21 | `F-HEAD2` | heading 24 | (no style) | Heading2 |
| 22 | `F-HEAD2` | heading 25 | (no style) | Heading2 |
| 23 | `F-HEAD2` | heading 26 | (no style) | Heading2 |
| 24 | `F-HEAD2` | heading e | (no style) | Heading2 |
| 25 | `F-LIST` | i.16 | (no style) | ListParagraph |
| 26 | `F-LIST` | i.17 | (no style) | ListParagraph |
| 27 | `F-LIST` | i.18 | (no style) | ListParagraph |
| 28 | `F-INVIS` | 7.2 | U+FEFF (invisible) | ∅ (deleted) |
| 29 | `F-INVIS` | 7.4 | U+FEFF (invisible) | ∅ (deleted) |
| 30 | `F-INVIS` | 23.66 | U+FEFF (invisible) | ∅ (deleted) |
| 31 | `F-INVIS` | 23.66 | U+FEFF (invisible) | ∅ (deleted) |
| 32 | `F-INVIS` | 24.26 | U+FEFF (invisible) | ∅ (deleted) |
| 33 | `F-INVIS` | 24.30 | U+FEFF (invisible) | ∅ (deleted) |
| 34 | `F-INVIS` | 24.44 | U+FEFF (invisible) | ∅ (deleted) |
| 35 | `F-INVIS` | 24.64 | U+FEFF (invisible) | ∅ (deleted) |
| 36 | `F-INVIS` | 24.70 | U+FEFF (invisible) | ∅ (deleted) |
| 37 | `F-INVIS` | 24.72 | U+FEFF (invisible) | ∅ (deleted) |
| 38 | `F-INVIS` | 24.80 | U+FEFF (invisible) | ∅ (deleted) |
| 39 | `F-INVIS` | 24.82 | U+FEFF (invisible) | ∅ (deleted) |
| 40 | `F-INVIS` | 24.94 | U+FEFF (invisible) | ∅ (deleted) |
| 41 | `F-INVIS` | 24.96 | U+FEFF (invisible) | ∅ (deleted) |
| 42 | `F-INVIS` | 24.112 | U+FEFF (invisible) | ∅ (deleted) |
| 43 | `F-INVIS` | 24.114 | U+FEFF (invisible) | ∅ (deleted) |
| 44 | `F-INVIS` | 24.168 | U+FEFF (invisible) | ∅ (deleted) |
| 45 | `F-INVIS` | 25.34 | U+FEFF (invisible) | ∅ (deleted) |
| 46 | `F-INVIS` | 26.202 | U+FEFF (invisible) | ∅ (deleted) |
| 47 | `F-INVIS` | 26.203 | U+FEFF (invisible) | ∅ (deleted) |
| 48 | `F-FOLIO` | 26.269 | . | ∅ (deleted) |
| 49 | `F-APOS` | bibliography | ' | ’ |
| 50 | `F-APOS` | bibliography | ' | ’ |
| 51 | `F-APOS` | bibliography | ' | ’ |
| 52 | `F-CELLBREAK` | term-45 | mtshan \|  med, mtshan ma ma mchis pa | mtshan med, mtshan ma ma mchis pa |
| 53 | `F-CELLBREAK` | person-318 | ye shes ’dod chags \|  \|  \|  chad pa | ye shes ’dod chags chad pa |
| 54 | `F-STDDEF` | term-3 | ∅ | . |
| 55 | `F-STDDEF` | term-8 | ∅ | . |
| 56 | `F-INVIS` | term-10 | U+FEFF (invisible) | ∅ (deleted) |
| 57 | `F-SPACE` | term-12 | ∅ |   |
| 58 | `F-INVIS` | term-200 | U+FEFF (invisible) | ∅ (deleted) |
| 59 | `F-INVIS` | term-200 | U+FEFF (invisible) | ∅ (deleted) |
| 60 | `F-INVIS` | person-95 | U+FEFF (invisible) | ∅ (deleted) |
| 61 | `F-INVIS` | person-95 | U+FEFF (invisible) | ∅ (deleted) |
| 62 | `F-INVIS` | person-96 | U+FEFF (invisible) | ∅ (deleted) |
| 63 | `F-INVIS` | person-96 | U+FEFF (invisible) | ∅ (deleted) |
| 64 | `F-INVIS` | person-101 | U+FEFF (invisible) | ∅ (deleted) |
| 65 | `F-INVIS` | person-101 | U+FEFF (invisible) | ∅ (deleted) |
| 66 | `F-INVIS` | person-102 | U+FEFF (invisible) | ∅ (deleted) |
| 67 | `F-INVIS` | person-102 | U+FEFF (invisible) | ∅ (deleted) |
| 68 | `F-INVIS` | person-103 | U+FEFF (invisible) | ∅ (deleted) |
| 69 | `F-INVIS` | person-103 | U+FEFF (invisible) | ∅ (deleted) |
| 70 | `F-INVIS` | person-104 | U+FEFF (invisible) | ∅ (deleted) |
| 71 | `F-INVIS` | person-104 | U+FEFF (invisible) | ∅ (deleted) |
| 72 | `F-INVIS` | person-114 | U+FEFF (invisible) | ∅ (deleted) |
| 73 | `F-INVIS` | person-114 | U+FEFF (invisible) | ∅ (deleted) |
| 74 | `F-INVIS` | person-117 | U+FEFF (invisible) | ∅ (deleted) |
| 75 | `F-INVIS` | person-117 | U+FEFF (invisible) | ∅ (deleted) |
| 76 | `F-INVIS` | person-121 | U+FEFF (invisible) | ∅ (deleted) |
| 77 | `F-INVIS` | person-121 | U+FEFF (invisible) | ∅ (deleted) |
| 78 | `F-INVIS` | person-122 | U+FEFF (invisible) | ∅ (deleted) |
| 79 | `F-INVIS` | person-122 | U+FEFF (invisible) | ∅ (deleted) |
| 80 | `F-INVIS` | person-128 | U+FEFF (invisible) | ∅ (deleted) |
| 81 | `F-INVIS` | person-128 | U+FEFF (invisible) | ∅ (deleted) |
| 82 | `F-INVIS` | person-129 | U+FEFF (invisible) | ∅ (deleted) |
| 83 | `F-INVIS` | person-129 | U+FEFF (invisible) | ∅ (deleted) |
| 84 | `F-INVIS` | person-130 | U+FEFF (invisible) | ∅ (deleted) |
| 85 | `F-INVIS` | person-131 | U+FEFF (invisible) | ∅ (deleted) |
| 86 | `F-INVIS` | person-131 | U+FEFF (invisible) | ∅ (deleted) |
| 87 | `F-INVIS` | person-137 | U+FEFF (invisible) | ∅ (deleted) |
| 88 | `F-INVIS` | person-137 | U+FEFF (invisible) | ∅ (deleted) |
| 89 | `F-INVIS` | person-163 | U+FEFF (invisible) | ∅ (deleted) |
| 90 | `F-INVIS` | person-163 | U+FEFF (invisible) | ∅ (deleted) |
| 91 | `F-APOS` | person-343 | ' | ’ |
| 92 | `F-INVIS` | person-533 | U+FEFF (invisible) | ∅ (deleted) |
| 93 | `F-INVIS` | person-533 | U+FEFF (invisible) | ∅ (deleted) |
| 94 | `F-TRAILCOMMA` | place-5 | ,  | ∅ (deleted) |
| 95 | `O-TITLE` | n.77 | Śīkṣāsamuccaya | Śikṣāsamuccaya |
| 96 | `O-TITLE` | n.156 | Sikṣāsamuccaya | Śikṣāsamuccaya |

## 3. Context flags (comments; do not block ingest)

### `O-TITLE`: Misspelled title (differs only by diacritics from its other occurrences) (2)

| Location | Comment |
|---|---|
| n.77 | Corrected “Śīkṣāsamuccaya” → “Śikṣāsamuccaya”. Spelling differs from the 24 other occurrences of this title. Please confirm (accept or reject the tracked change). |
| n.156 | Corrected “Sikṣāsamuccaya” → “Śikṣāsamuccaya”. Spelling differs from the 24 other occurrences of this title. Please confirm (accept or reject the tracked change). |

### `C-SPONSOR`: Sponsorship placeholder (apply before publication) (1)

| Location | Comment |
|---|---|
| ac.3 | Sponsorship placeholder. Sponsors may be confirmed shortly before publication: the digital editor applies the sponsorship text before publication. (“[Sponsored by XXXXX]”) |

### `C-STANZA`: Stanza not 4 lines (20)

| Location | Comment |
|---|---|
| 1.212 | Stanza has 8 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 5.19 | Stanza has 2 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 7.20 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 10.38 | Stanza has 6 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 12.60 | Stanza has 2 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 12.61 | Stanza has 8 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 14.44 | Stanza has 6 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 14.45 | Stanza has 6 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 18.25 | Stanza has 8 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 19.13 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 20.10 | Stanza has 9 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 20.36 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 20.42 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 21.20 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.55 | Stanza has 6 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.56 | Stanza has 6 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.65 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.66 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.69 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |
| 23.70 | Stanza has 5 lines (most stanzas have 4). Merged or split stanza, or intentionally irregular? |

### `C-VERSE`: Prose styled as Verse (1)

| Location | Comment |
|---|---|
| 23.46 | This paragraph is styled Verse but reads as prose (one line ending in a colon). Restyle as prose? |

### `C-CITE`: Citation query (1)

| Location | Comment |
|---|---|
| i.6 | “Madhyamakāvatāra, Toh 3862”: in the 84000 catalog Toh 3862 is the autocommentary (An Explanation of “Entering into the Middle Way”); the root verses are usually Toh 3861. Please check with the translator. |

## 4. Converted automatically at ingest (no action needed)

| Markup | Count | At ingest |
|---|---|---|
| `<q>…</q>` | 1 (i.5) | tags removed; `blockquote` span |
| `<break>` | 1 (before 1.2) | removed; `leading-space` on the following passage |
| `<Reference Toh …>` in passages | 5 | tag removed; pending-link comment over the preceding word (publication status checked at ingest) |
| `<Reference Toh …>` in glossary definitions | 8 | handled in the glossary staging step |
| Italics | 625 | classified automatically; 75 uncertain → `span` `[{"text-style":"emphasis"}]` |

**Reference tags**

| Location | Comment anchor | Target | Tag text |
|---|---|---|---|
| i.6 | “3862” | `toh3862` | Reference Toh 3862 |
| i.7 | “3887” | `toh3887` | Reference Toh 3887 |
| i.7 | “3872” | `toh3872` | Reference Toh 3872 |
| i.23 | “340” | `toh340` | Reference Toh 340 |
| n.118 | “343” | `toh343` | Reference Toh 343 |
| term-12 (definition) | (staging) | `toh4087` | Reference Toh 4087 111.b |
| term-23 (definition) | (staging) | `toh4087` | Reference Toh 4087 112.b |
| term-24 (definition) | (staging) | `toh4087` | Reference Toh 4087 119.b |
| term-25 (definition) | (staging) | `toh4087` | Reference Toh 4087 120.b |
| term-26 (definition) | (staging) | `toh4087` | Reference Toh 4087 121.b |
| term-27 (definition) | (staging) | `toh4087` | Reference Toh 4087 122.a |
| term-28 (definition) | (staging) | `toh4087` | Reference Toh 4087 124.b |
| term-29 (definition) | (staging) | `toh4087` | Reference Toh 4087 126.a |

## 5. Glossary (structure only; content is validated post-ingest in staging)

- Tables present: terms, people, places, texts.
- Seven columns in every table: yes.
- Chinese column: empty.
- Rows without Tibetan: 1 (valid: Sanskrit- or Chinese-only sources; not flagged).

## 6. Open questions for the digital editor

None for this document. (B1–B6 decided 2026-11-17; glossary questions E3–E6 move to post-ingest staging.)

## 7. Checks

- Folio markers: 334 sides, F.1.b → F.168.a, continuous (no gaps or reversals).
- Endnotes: 182 notes, all referenced.
- No pre-existing tracked changes in the source document.
- Round trip: after accepting all of Claude's changes the document converts with identical passage labels (2877); 22 text differences, all matching a logged change.
- Original Word comments: 8 of 8 preserved.
