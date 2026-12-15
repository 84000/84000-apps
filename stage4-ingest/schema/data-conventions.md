# Data conventions in `passages` / `passage_annotations` (observed)

Surveyed 2026-11-13 from 84000 Production (`ivwvvjgudwqwjbclvfjy`). The reference work is Toh 138, *The Ratnaketu Dhāraṇī* (work `c4f5dd92-…`, xmlId `UT22084-056-006`), plus counts across 5 works. Read-only Supabase notebooks: "Word ingest: annotation conventions", "…annotation details", "…folios, headings, recent imports", "…Toh 60 folio lookup".

Extended 2026-11-24 from Studio draft snapshots (Toh 307 tables, Toh 287 and Toh 1-1 lists and deep headings, Toh 138 indent/mantra, Toh 287 small caps). The Word template → annotation mapping built on these conventions is in **`schema/template-mapping.md`**.

Decisions taken since the survey (Celso, 2026-11-17) are marked **Decided**.

## Toh 60 target

- `works` row exists: uuid `61a1fa1f-a426-4fca-82e8-4cb061e07e29`, xmlId `UT22084-042-001`, publicationStatus `2.b`.
- **No passages yet.** The ingest is a clean insert.
- `passages.toh` is null on the reference work. Work identity is `work_uuid`.
- **Decided (B6):** `passages.toh` is filled **only** when a work has two distinct versions of a passage depending on the Toh variant (rule to be fine-tuned). Otherwise it stays null. Toh 60 has a single Toh variant → null.

## Passage types (observed on Toh 138; Appendix on Toh 307)

| Section | Header `type` | Body `type` | Header label | Header xmlId suffix | Body labels | Header content |
|---|---|---|---|---|---|---|
| Summary | `summaryHeader` | `summary` | `s.` | `-summary` | `s.1…` | Summary |
| Acknowledgment | `acknowledgmentHeader` | `acknowledgment` | `ac.` | `-acknowledgment` | `ac.1…` | Acknowledgments |
| Introduction | `introductionHeader` | `introduction` | `i.` | `-introduction` | `i.1…` | Introduction |
| The Translation | `translationHeader` | — | null | null (parent null) | — | The Translation |
| Body title | — | `translation` | null | `-body-title` (parent `-translation`) | — | e.g. “The Noble Mahāyāna Sūtra The Ratnaketu Dhāraṇī …” |
| Homage | `translationHeader` | `homage` | `h.` | `-homage` | `h.1…` | Homage |
| Prologue | `prologueHeader` | `prologue` | — | — | — | — |
| Chapter N | `translationHeader` | `translation` | `N.` | `-chapter-N` | `N.1…` | “Chapter 1” or “Chapter 1: The Introduction” |
| Colophon | `colophonHeader` | `colophon` | `c.` | `-colophon` (sub-heading `-colophon-1`, label "") | `c.1…` | Colophon |
| Abbreviations | `abbreviationsHeader` | `abbreviations` | `ab.` | **`-notes`** (TEI legacy; see below) | label **""**, parent `-notes-1` | Abbreviations |
| Endnotes | `endnotesHeader` | `endnotes` | `n.` | `-end-notes` | `n.1…` | Notes |
| Appendix | `appendixHeader` | `appendix` | `ap.` | `-appendix` | `ap1.1…` (Toh 307) | e.g. “Tables” |

- **Sub-heading passages** (below the section heading) take the section's body type, label `""`, heading level by outline (observed: Toh 287 h4–h7, Toh 307 h3).
- **No bibliography passage type.** Bibliography lives in the `bibliographies` table, so it's out of scope for passage ingest.
- **xmlId**: `{work xmlId}-{n}` for body passages. n is a unique number (TEI legacy, not sequential). Headers use the section ids below.
- **sort**: unique per work and increasing, with gaps (e.g. 2, 4, 37, 39…). Only the order matters.

## `parent`: heading outline (Decided: B5 for the Introduction, extended to all sections 2026-11-17)

Every section follows the heading outline. The heading levels (H1, H2, H3, …) of the parent heading determine the structure:

- Each section heading starts a **section id**: `{work}-{base}`.
- Each heading level below the section heading adds a `-n` segment; numbering restarts under each parent heading. A skipped level counts as `1`.
- A body passage's `parent` is the id of the most recent heading above it.
- A heading passage takes its own id as `xmlId`, and `parent` = its own id (header convention).

| Section heading (Word) | Base id |
|---|---|
| H1 Summary / Acknowledgements / Introduction / Abbreviations / Appendix | `-summary`, `-acknowledgment`, `-introduction`, `-abbreviations`, `-appendix` |
| H2 chapter in The Translation | `-chapter-N` (Prologue `-prologue`, Epilogue `-epilogue`) |
| H2 Colophon | `-colophon` |
| Endnotes (no heading in Word) | `-end-notes` |

Examples:

| Position | `parent` |
|---|---|
| after the H1 “Introduction”, before any H2 | `{work}-introduction` |
| after the 1st / 2nd H2 of the Introduction | `{work}-introduction-1` / `-introduction-2` |
| after the 4th H3 within the 1st H2 section | `{work}-introduction-1-4` |
| chapter 3 body, before any sub-heading | `{work}-chapter-3` |
| after the 2nd H3 inside chapter 3 | `{work}-chapter-3-2` |
| after H3 → H4 → … → H9 inside chapter 2 (template sample) | `{work}-chapter-2-1-1-1-1-1-1-1` |
| after the 1st H3 inside the Colophon | `{work}-colophon-1` (matches the observed `-colophon-1`) |

Interpretation notes (scripts v2): chapters keep their established `-chapter-N` id rather than `-translation-1`, `-translation-2` …; Abbreviations use `-abbreviations` under the new scheme instead of the TEI-legacy `-notes` / `-notes-1` seen on Toh 138.

## Annotation `content` shape

The `content` jsonb is a **JSON array**. It is usually an array of single-key objects, e.g. `[{"heading-level":"h2"},{"heading-type":"section-title"}]`. Some types use one multi-key object, e.g. folio `mention`. Empty payload = `[]`.

Note: the Studio API (`get-translation-passages`) flattens these payloads into camelCase fields (`level`, `class`, `tableBodyRow`, `glossaryInstance`); the stored type strings are kebab-case (`table-body-row`, `glossary-instance`), as in the snapshot `annotations.jsonl`.

## Annotation types and payloads

| type | span/point | content | use |
|---|---|---|---|
| `heading` | span (whole header) | `[{"heading-level":"h2"},{"heading-type":"section-title"}]` | h2 = top-level sections (Summary, Ack, Intro, The Translation, Abbreviations, Appendix, Notes); h3 = chapters, homage, colophon; deeper sub-headings h4… (Toh 287 up to h7). Word Heading *n* → `h{n+1}`. `heading-type` values seen: `section-title`, `body-title-honorific`, `body-title-main`, `table-label` (h5, Toh 307) |
| `paragraph` | span | `[]` | **only when a passage holds more than one paragraph** (e.g. ac.1 = 2 paragraph spans; Toh 307 1.1, 1.2). Spans include the joining space. A single-paragraph passage has none |
| `line-group` | span (whole stanza) | `[]` | verse passage |
| `line` | span | `[]` | verse lines, **joined by a single space; each line span includes its trailing space** (0–20, 20–43, …) |
| `trailer` | span (whole passage) | `[]` | chapter-end trailer |
| `blockquote` | span | `[]` | block quotation. **Decided (B3):** also produced from `<q>…</q>` |
| `indent` | span | `[]` | indented block (mantras; Toh 138 h.4, 3.38) |
| `mantra` | span | `[{"lang":"Sa-Ltn"}]` | semantic mantra tag (Toh 138); not produced from Word styles |
| `list` | span (whole list) | `[{"list-spacing":"horizontal"},{"list-item-style":"dots"}]`; `list-item-style` `dots` / `numbers` / `letters` / `roman_numerals` (legacy: `none`, with the number typed in the item text); `{"nesting":1}` (number) on sub-lists | `dots` Toh 3808 4.501, `numbers` Toh 12 i.75, `letters` sub-list Toh 1-2 i.53, `roman_numerals` Toh 4568-1 ap. A nested list sits **inside** its parent `list-item` span. `list-spacing` also `vertical`; ingest uses `horizontal` (decided) |
| `list-item` | span | `[]` | one per item, including its trailing space (and any nested list) |
| `table` | span | `[]` | whole table (Toh 307 ap1.1–ap1.6). One table per passage, optionally preceded in the same passage by a `table-label` heading |
| `table-body-row` | span | `[]` | one per row, including the trailing space |
| `table-body-header` | span | `[]` | cells of the header (first) row |
| `table-body-data` | span | `[]` | other cells; cells joined by one space, each including its trailing space |
| `end-note-link` | point | `[{"uuid": <endnote passage uuid>, "endnote_xmlId": <endnote passage xmlId>}]` | at the reference position |
| `mention` (folio) | point | `[{"toh":"toh138","type":"folio","uuid":<folios.uuid>,"same_work":true}]` | Degé folio milestone `[F.x.a]` |
| `mention` (bampo) | point | `[{"toh":…,"text":"[B1]","type":"folio","uuid":<folios.uuid>,"subtype":"bampo","same_work":true}]` | bampo milestone `[B1]` |
| `mention` (work) | point | `[{"type":"work"},{"href":"/translation/toh212.html"},{"uuid":<work uuid>},{"toh":"toh212"},{"text":<title>},{"lang":"en"}]` | cross-reference to another text. **Not created by ingest** from `<Reference Toh …>` |
| `span` | span | `[{"text-style":"foreign"},{"lang":"Sa-Ltn"}]` / `"Bo-Ltn"` / `"Pi-Ltn"` | italic Sanskrit / Wylie / Pali |
| `span` | span | `[{"text-style":"emphasis"}]` | italic emphasis. **Decided:** the **default** for English emphasis and the fallback for any doubtful italic |
| `span` | span | `[{"text-style":"distinct"}]` | **Decided:** treated as **equivalent** to `emphasis`; ingest emits `emphasis` |
| `span` | span | `[{"text-style":"small-caps"}]` | **content holds Unicode small caps** (`ᴄᴇ`; Toh 287 i.6) |
| `span` | span | `[{"text-style":"text-bold"}]` | Word bold (Toh 1183 1.1.7) |
| `span` | span | `[{"text-style":"underline"}]` | Word underline (Toh 354 n.18) |
| `inline-title` | span | `[{"lang":"en"}]` / `[{"lang":"Sa-Ltn"}]` | italic titles |
| `leading-space` | point at 0 | `[]` | space before the passage. **Decided (B1):** produced from `<break>` on the following passage |
| `abbreviation` | span `[0, len(sigla)+1)` (includes the space) | `[]` | Abbreviations rows: `"D Tibetan Degé edition"` |
| `has-abbreviation` | span (expansion) | `[]` | |
| `internal-link` | span | `[{"type":"passage"},{"label":"1."},{"uuid"},{"href": <passage xmlId>},{"link-text-lookup":"passageLabel"},{"same_work":true},{"subtype":"translationHeader"}]` or `[{"href":"/entity/passage/<uuid>"},{"uuid"},{"type":"passage"}]` | link to a passage (Toh 1-1). The `passageLabel` lookup keeps the link text current. Set by markup, not by ingest (I-LINK comment) |
| `link` | span | `[{"href": url}]` | external hyperlink; produced from Word hyperlinks |
| `glossary-instance` | span | `[{"type":"glossary","uuid","glossary_xmlId"},{"authority"}]` | **glossary-pass skill**, not ingest |
| `comment` | span | `[{"uuid": <comments row>}]` | draft-only. Also anchors pending reference links (see below) |
| `deprecated-reference` | span over `{TK4}`-style tokens | `[]` | legacy, not produced |

## `<Reference Toh N [note]>` tags (Decided, B2)

Standard form: `<Reference Toh ` + Toh number (`3682`, `1-6`, …) + optional note (`F.111.a`, any citation note) + `>`. At ingest:

1. Target = `toh` + the number (`toh3682`). Look up its `works.publicationStatus`.
2. Add a `comment` annotation over the full word immediately preceding the `<` (without surrounding punctuation), pointing to a `comments` row by the Claude account:
   - **not published** → tags `{claude, pending}`; content with `target: "toh3682"` and `text: "Reference Toh 3682 F.111.a"`;
   - **published** (`1` or `1.a`) → tags `{claude}`; same `target` and `text`, plus “This text is published. Activate the link from the editor with a mention.”
3. Delete the tag (and the space before it), then compute offsets.

Malformed `<Reference …>` tags are critical in pre-ingest (rule C-REF). Full rule: I-REFLINK in `rules/formatting-rules.md`. `docx_ingest.py` emits these as provisional `reflink` records (anchor span + target + text).

## Folios

- `folios` rows: `source_text_uuid`, `volume_number`, `folio_number`, `side` (`a`/`b`), `page_number`, `xmlId`.
- Degé Kangyur `source_text_uuid` = `f2c5e900-6cae-4d03-af89-bf19e5404754`. Toh 60 = vol 42, F.1.b (`83b926f5-…`) to F.168.a (`ceb40f4c-…`). Both exist.
- A `[F.12.a]` marker resolves to `folios.uuid` with (Degé, vol 42, 12, 'a'). `[B1]` resolves to the folio where it occurs (the preceding/following folio marker).
- v3: markers are converted in the translation body only (chapters, colophon); a `[F.x.a]` in the introduction, notes or appendix is a citation and stays as text (N-FOLIO).

## Other tables noted

`folio_annotations` (one row per work with `annotation_type` = `work`, matched on `work_uuid` (`toh` is stored without the prefix, e.g. `60`): the work's folio range `start_folio_uuid` / `end_folio_uuid`, volume, pages, and `source_description`, which ingest replaces with the Word *Canonical Reference* text; Toh 60's current value `vol:42, ff.1r-168r(pp.1-335)` is an old format), `bibliographies` (bibliography rows), `glossaries` / `names` / `authorities` (glossary pass), `titles` (work titles: `type` `mainTitle` / `longTitle` / `otherTitle` / `toh`, `language` `bo` / `Bo-Ltn` / `en` / `Sa-Ltn` / `zh`; front matter of the template), `stg_passages` and `stg_passage_annotations` (staging for CSV imports), `work_publish_status` (statement triggers mark drafts touched), `published_*` (publish snapshots; ingest writes only to draft tables). Glossary staging tables for post-ingest validation: to design.
