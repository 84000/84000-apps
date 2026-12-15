# Word template → database mapping (v3.3, 2026-12-14)

The authoritative map from the 84000 Word translation template to `passages`, `passage_annotations` and the work metadata. Worked example: **`84000_Sample_text.docx`** (Celso's template sample, with his comments; run: `findings/sample_inspection_v1.md`). Implemented by `scripts/docx_ingest.py` v3. Rule IDs refer to `rules/formatting-rules.md` v3. Works catalogued under several Tohs (Toh-variant works, e.g. Toh 772 / 907) add three rules, summarised in section 2a and specified in `design/toh-variant-works.md`.

Annotation shapes marked **observed** were checked on 2026-11-24 against live draft data (Studio snapshots of Toh 307, Toh 287, Toh 1-1, Toh 138). Shapes marked **decided** were confirmed by Celso on 2026-11-24 (with examples in the data). Shapes marked **proposed** still need confirmation (see *Open questions*).

## 1. Document zones

| Zone (Word) | Ingest | Source |
|---|---|---|
| Team table, “Text Categories and Types”, “Keywords” tables (before **List of Titles**) | **Ignored.** Tracked in Project Management; metadata scheme not designed yet | Celso, comments 0 and 1 |
| H1 **List of Titles** … H1 **Canonical Reference** (incl. the Tantra checkbox) | Work metadata (section 2), not passages | comments 4–8 |
| H1 **Summary** → last paragraph of **Introduction** | Front matter passages | comments 9, 10 |
| H1 **The Translation** → end of **Colophon** | Body passages | comments 11, 15 |
| H1 **Abbreviations**, **Appendix** | Back matter passages | comment 16 |
| Endnotes (Word endnotes, no heading) | `endnotes` passages under an `endnotesHeader` “Notes” | |
| H1 **Bibliography** | `bibliographies` table (separate step); pre-ingest only applies F-APOS / F-INVIS. Placeholder headings dropped | |
| H1 **Glossary** + H1 `terms` / `people` / `places` / `texts` | Glossary staging (separate step); pre-ingest checks structure (G-STRUCT) | comment 20: `texts` usually blank or omitted |

The Heading 1 texts are fixed in the template and determine the sections. Section order in the template: List of Titles · Additional Titles · Canonical Reference · Summary · Acknowledgements · Introduction · The Translation · Abbreviations · Bibliography · Appendix · Glossary. Bibliography and Glossary are **skipped, not a stop**: an Appendix after the Bibliography is still ingested (v2 stopped at the Bibliography). An unknown Heading 1 after the front matter has begun is critical (S-HEAD1); its content would otherwise be lost.

## 2. Work metadata (front matter)

| Word | Target | Notes |
|---|---|---|
| List of Titles: 9 lines in fixed order, unlabeled | `titles` | see table below |
| Additional Titles (one per paragraph) | `titles`, type `eft:otherTitle` | Language to set (not given in the document). The bracketed instruction “[List any additional titles here…]” is ignored |
| Canonical Reference: “Toh N” | checked against the target work | mismatch → **S-TOH** (critical) |
| Canonical Reference: “Degé Kangyur, vol. 90 (rgyud, pha), folios 186.a–191.b” | `folio_annotations.source_description` on the row with `folio_annotations.work_uuid` = the target work **and** `annotation_type` = `work` (Toh 60: `work_uuid` `61a1fa1f-…`; the `toh` column holds `60`, without the prefix) | **Decided.** The Word text **replaces** the current value, which is in an old format (Toh 60: `vol:42, ff.1r-168r(pp.1-335)` → the Word wording). The row holds the work's folio range (`start_folio_uuid` / `end_folio_uuid`, Toh 60: F.1.b–F.168.a); the folio range in the Word text is also checked against the folio markers (report, *Checks*) |
| “☒ Check this box to add a Tantra Warning …” | `works.restriction` (☒ → true, ☐ → false) | comment 8 |
| (multi-Toh works) | the work-level `folio_annotations` row whose `toh` is the ingested Toh | a work catalogued under several Tohs has one `work` row per Toh (seed: Toh 727 / 745 / 1000). For a Toh-variant document see section 2a |

**Title slots** (comment 5; language codes corrected where the comment has an evident slip, confirmed against `get-work-titles` on Toh 307, which uses `bo` for Tibetan script, `Bo-Ltn` for Wylie, `en`, `Sa-Ltn`, `zh`, and type `otherTitle`):

| # | Slot | type | language |
|---|---|---|---|
| 1 | Main Title Tibetan Wylie | `eft:mainTitle` | `Bo-Ltn` |
| 2 | Main Title Tibetan | `eft:mainTitle` | `bo` |
| 3 | Main Title English | `eft:mainTitle` | `en` |
| 4 | Main Title Sanskrit | `eft:mainTitle` | `Sa-Ltn` |
| 5 | Long Title Tibetan | `eft:longTitle` | `bo` (comment says `Bo-Ltn`) |
| 6 | Long Title Tibetan Wylie | `eft:longTitle` | `Bo-Ltn` |
| 7 | Long Title English | `eft:longTitle` | `en` (comment says `bo`) |
| 8 | Long Title Sanskrit | `eft:longTitle` | `Sa-Ltn` |
| 9 | Chinese Title | `eft:otherTitle` | `zh` |

A slot that still holds its template label (“Main Title English”) is a leftover placeholder: **not imported**, and listed in one non-critical comment (C-TITLE) as a reminder for the digital editor. **Decided.** The language corrections above (slots 5, 7, 9) are **confirmed** by Celso.

## 2a. Toh-variant works (v3.3, decided 2026-12-14)

One work, several Tohs (e.g. Toh 772 / 907). Passages are taken to be identical across the variants; differences are explained in notes or comments and integrated by the digital editors after the ingest, so `passages.toh` stays null. Variants are ordered by Toh number and lettered x, y, z. Full specification and examples: `design/toh-variant-works.md`.

| Word (under H1 **Canonical Reference**) | Target | Pre-ingest |
|---|---|---|
| Toh list, one paragraph: `Toh 772, Toh 907` | checked against **production** `works.toh` (`toh772,toh907`): the Tohs must already be merged on the target work | other forms → **F-TOHLIST** (fix); not merged / sets differ → **S-TOHVAR** (critical) |
| One source description per Toh, one paragraph each: `Degé Kangyur, vol. 96 (rgyud, wa), folios 105.b–111.b` / `Degé Kangyur, vol. 101 (gzungs, e), folios 233.a–239.a` | `folio_annotations.source_description` on **that Toh's** work-level row (`annotation_type` = `work`, `toh` = `772` / `907`), replacing the old value | run together → **F-SRCDESC** (fix, automatic); missing, malformed or not matching the Toh's row → **C-SRCDESC** (flag; that row is left as it is) |

| Word (translation body) | Annotation | Pre-ingest |
|---|---|---|
| `[Fx.106.a]` (1st variant), `[Fy.236.a]` (2nd), `[Fz…]` (3rd) | folio `mention`, `toh` = the variant's Toh, `uuid` = the folio in the variant's volume | other forms → **F-FOLIOVAR** (fix); unassignable → **C-MARKUP** (critical); markers for only some variants → **C-FOLIOVAR** (flag on the first folio marker; ingest approved) |

## 3. Passages

One passage per Word paragraph (hard return), except: a **list** (all its consecutive list paragraphs) is one passage, a **table** is one passage, the **body title** (two paragraphs) is one passage, and an **endnote** is one passage whatever its paragraphs. Empty / tab-only paragraphs are dropped (N-SPACER). Passage merging beyond this (Celso's note on chapter 1.5: merge/split markers) is an open question.

| Passage | `type` | `label` | `xmlId` | `parent` |
|---|---|---|---|---|
| Section heading (H1 Summary, Acknowledgements, Introduction, Abbreviations, Appendix) | `summaryHeader`, `acknowledgmentHeader`, `introductionHeader`, `abbreviationsHeader`, `appendixHeader` | `s.`, `ac.`, `i.`, `ab.`, `ap.` | `{work}-summary` … | = xmlId |
| H1 The Translation | `translationHeader` | null | null | null |
| Body title (1st + 2nd paragraph after “The Translation”) | `translation` | null | `{work}-body-title` | `{work}-translation` |
| Chapter heading (H2 “Chapter N[: title]”, Prologue, Epilogue) | `translationHeader` | `N.` | `{work}-chapter-N` | = xmlId |
| H2 Colophon | `colophonHeader` | `c.` | `{work}-colophon` | = xmlId |
| Sub-heading (H2 in front/back matter; H3+ in chapters and colophon) | the section's type | `""` | outline id, e.g. `{work}-introduction-2`, `{work}-chapter-2-1-1` | = xmlId |
| Endnotes heading (generated) | `endnotesHeader` | `n.` | `{work}-end-notes` | = xmlId |
| Body passage | `summary`, `acknowledgment`, `introduction`, `translation`, `colophon`, `abbreviations`, `appendix`, `endnotes` | `s.1`, `i.12`, `3.4`, `c.2`, `ap.1`, `n.7` … (abbreviation rows: `""`) | `{work}-{n}` at ingest | most recent heading id (heading outline) |

The heading outline (`parent`) is the v2 scheme (`schema/data-conventions.md`). Placeholder headings (“Main Section [placeholder heading—will be removed in publication]”) are dropped. The converter keeps its own unique working labels (`i.h2`, `2.h1-1`, `t.title`) for reports and the round trip; the database label is in `db_label`.

## 4. Paragraph styles → annotations

All block annotations are spans over the whole passage (or the whole paragraph, inside multi-part passages), content `[]` unless shown.

| Word paragraph style | Annotations | Status |
|---|---|---|
| Heading 1 … Heading 9 | header passage; `heading` `[{"heading-level":"h{n+1}"},{"heading-type":"section-title"}]` (H1 → h2, H2 → h3, … H9 → h10) | observed (h2 sections, h3 chapters/colophon, h5 table labels, up to h7 in Toh 287) |
| typed `<level N heading>` + heading text, at the start of a paragraph | as Heading N: `h{N+1}`; tag removed | the tag elsewhere → **C-HEADTAG** (critical) |
| Body title, 1st paragraph | `heading` `[{"heading-level":"h2"},{"heading-type":"body-title-honorific"}]` | comment 12; observed |
| Body title, 2nd paragraph | `heading` `[{"heading-level":"h2"},{"heading-type":"body-title-main"}]` | comment 13; observed (Toh 307). One paragraph only → `body-title-main` |
| Normal | none (a `paragraph` span only when a passage holds more than one paragraph) | observed |
| **Verse** | `line-group` over the paragraph (hard return); one `line` per line (soft returns), lines joined by one space, each `line` span including its trailing space | observed |
| **Block** | `blockquote` | observed (`[]`) |
| **Block-Verse** | `blockquote` + `line-group` + `line`s | |
| **Mantra** | `indent` | observed (`[]`). Not in the current template's style list; supported anyway |
| **Mantra-Block** | `indent` + `blockquote` | |
| **Mantra-Block-Verse** | `indent` + `blockquote` + `line-group` + `line`s | |
| **Trailer** | `trailer` | observed |
| List Paragraph / any paragraph with Word numbering | list (section 5) | |
| any other style (e.g. Word's Quote, Intense Quote) | none; **C-STYLE** (non-critical, once per style) | |

Consecutive Block paragraphs stay separate passages, each with its own `blockquote` (same as `<q>` spanning paragraphs). `<q>…</q>` typed tags still produce `blockquote` spans (N-QUOTE). The semantic `mantra` annotation (`[{"lang":"Sa-Ltn"}]`, seen on Toh 138) is **not** produced from styles: the Mantra styles give layout (`indent`) only.

## 5. Lists

Consecutive list paragraphs (List Paragraph style or Word numbering) form **one passage**:

- `list` over the whole list; content `[{"list-spacing":"horizontal"},{"list-item-style": <style>}]`;
- `list-item-style` comes from Word's built-in list format and is set **on the `list`, not on the items**: bullets → `dots`, numbers → `numbers`, letters (lower or upper case) → `letters`, Roman numerals (lower or upper case) → `roman_numerals`;
- one `list-item` per item (content `[]`), items joined by one space, each span including its trailing space;
- a deeper Word level opens a **nested `list` inside the parent item** (the item span covers its sub-list), content adds `{"nesting": k}` (k = 1 for the first sub-level; stored as a number, as in the data), with its own `list-item-style` from its Word level;
- Word's numbers and letters are **not** written into the text: the reader renders them from `list-item-style`.

**Decided** (Celso 2026-11-24). Examples in the data: `dots` Toh 3808 4.501; `numbers` Toh 12 i.75; `letters` in a nested list (`{"nesting":1}`) inside a `numbers` list, Toh 1-2 i.53; `roman_numerals` Toh 4568-1 ap. (which also uses `numbers` and `letters`). `list-spacing` `horizontal` is the default (may be specified later). Older data (Toh 287, Toh 1-1) has numbers typed in the item text with `list-item-style` `none`; ingest does not produce that form.

Sample result: i.6 bullets → `dots`; i.7 `Item one Item two Item three Item three A …` → `numbers`, with the “Item three A–D” sub-list nested inside item 3 (`numbers`, `{"nesting":1}`, Word format `%1.%2.`); i.8 → `letters`.

## 6. Tables

A Word table in a passage section (Introduction, chapters, Appendix, …) or in an endnote is **one passage** (in an endnote, part of the note's passage):

- `table` over the table;
- `table-body-row` per row;
- `table-body-header` per cell of the **first row**, `table-body-data` per other cell;
- cells joined by one space, each cell span including its trailing space; paragraphs inside a cell joined by one space. All content `[]`.

Observed on Toh 307 ap1.1–ap1.6 (the tables Celso cites). There a `heading` `[{"heading-level":"h5"},{"heading-type":"table-label"}]` precedes the table in the same passage; the template has no table-caption convention yet (open question). Bold in header cells is ignored (it is the look of the header row). Tables before the List of Titles (team, categories, keywords) and glossary tables are not passages.

## 7. Character formatting and inline content

| Word | Annotation | Status |
|---|---|---|
| Italic | auto-classified (N-ITALIC): `span` foreign `Sa-Ltn`/`Bo-Ltn`/`Pi-Ltn`, `inline-title`, or `span` `[{"text-style":"emphasis"}]` (default and doubt) | v2 rule |
| Small caps | text converted to Unicode small capitals (`ce` → `ᴄᴇ`), `span` `[{"text-style":"small-caps"}]` | observed (Toh 287: content “ᴄᴇ”) |
| Bold | `span` `[{"text-style":"text-bold"}]` | **decided**; observed Toh 1183 1.1.7 (“thus did I hear”). Ignored inside headings and table header rows (part of their look) |
| Underline | `span` `[{"text-style":"underline"}]` | **decided**; observed Toh 354 n.18 (“wear furs, drink blood, and are illiterate”) |
| Hyperlink | `link` `[{"href": url}]` (the Word anchor is appended as `#…`) | observed shape (`link` `[{"href"}]`). A link to an 84000 passage (`read.84000-translate.org/translation/toh83#UT22084-044-003-14`) also gets an ingest comment **I-LINK** so that markup converts it to a dynamic `internal-link` (`{"type":"passage"},{"uuid"},{"href": xmlId},{"link-text-lookup":"passageLabel"}` …, observed on Toh 1-1) |
| Endnote reference | `end-note-link` point, resolved at ingest | v2 |
| `[F.n.a]` / `[B n]` | folio / bampo `mention` points, **only in the translation body** (chapters, colophon). In the front matter, notes or appendix they stay as text (N-FOLIO) | **decided** (Celso 2026-11-24) |
| `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (Toh-variant works) | folio `mention` with the variant's `toh` and folio (section 2a) | **decided** (Celso 2026-12-14) |
| Wingdings / Symbol characters (`w:sym`) | the Unicode character (Wingdings F0E0 → “→”) | |
| Page breaks | ignored (soft line breaks only are breaks) | |
| `<q>`, `<break>`, `<Reference Toh …>` | v2 rules N-QUOTE, N-BREAK, N-REF / I-REFLINK | v2 |

## 8. Abbreviations

A paragraph `sigla<TAB>expansion` → passage `"sigla expansion"`, label `""`, `abbreviation` span `[0, len(sigla)+1)` (includes the space) and `has-abbreviation` over the expansion, both `[]` (observed shapes). Explanatory paragraphs without a tab are ordinary `abbreviations` passages with a label.

## 9. Endnotes

One passage per endnote, `endnotes` type, labels `n.1…` in reference order. A note with several paragraphs gets a `paragraph` span per paragraph; a table inside a note gets the table annotations (sample n.4). Comments about a note are anchored on its reference mark in the body.

## 10. What pre-ingest flags in a template document

| Rule | Class | What |
|---|---|---|
| C-TEMPLATE | critical | Template instructions or role placeholders left in the text: “[Please …]”, “Acknowledgement template …”, TRANSLATOR, EDITOR(S), COPYEDITOR, TECHNICAL EDITOR |
| C-HEADTAG | critical | `<level N heading>` not at the start of a paragraph |
| S-HEAD1 | critical | Unknown Heading 1 after the front matter |
| S-TOH | critical | Canonical Reference Toh ≠ target work |
| S-TOHVAR | critical | Toh-variant work: listed Tohs not all merged on the target work in production `works.toh` |
| F-TOHLIST, F-SRCDESC, F-FOLIOVAR | fix | Toh-variant work: Toh list, source-description paragraphs, folio markers standardised (section 2a) |
| C-SRCDESC, C-FOLIOVAR | non-critical | Toh-variant work: source description missing or malformed; folio markers for only some variants |
| C-TITLE | non-critical | Title slots still holding the template labels (not imported; reminder for the digital editor) |
| C-STYLE | non-critical | Paragraph style without a mapping (once per style) |

## Decided 2026-11-24 (Celso)

| Question | Decision |
|---|---|
| Title placeholders | Not imported; one non-critical C-TITLE comment as a reminder for the digital editor |
| Title languages / types | Corrections confirmed: Long Title Tibetan `bo`, Long Title English `en`, Chinese and additional titles `eft:otherTitle` |
| Source description | `folio_annotations.source_description`, row with the work's `work_uuid` and `annotation_type` = `work` (`toh` is stored without the prefix, so the work ID is the match key); the Word text replaces the old-format value |
| List styles | `list-item-style` on the `list`: `dots` / `numbers` / `letters` / `roman_numerals` from Word's list format; sub-lists `{"nesting": k}`; `list-spacing` `horizontal` by default |
| Bold / underline | `text-bold` / `underline` text-styles |
| Folio markers | Converted only in the translation body; front matter and notes keep them as text |
| Toh-variant works (2026-12-14) | Three rules only: Toh list + `works.toh` check; one source description per Toh; variant folio markers `[Fx…]` / `[Fy…]` / `[Fz…]`. `passages.toh` null (section 2a) |

## Open questions

1. **Additional Titles:** their language (not given in the document).
2. **Table captions / labels:** the data has a `table-label` heading before each table (Toh 307). Template convention? First row always a header row?
3. **Folio markers:** keep the regex, or add a character style for folios (Celso's note in chapter 1.6)?
4. **Passage merging** (chapter 1.5): merge/split marker in Word, trimming by the digital editor, or merging in the editor after import?
5. **Typed headings:** confirm the form “`<level 10 heading>Heading text`” at the start of the paragraph.
6. **Heading type for chapters:** imported as `section-title`; markup sets chapter/section later (comment 14). Confirm.
