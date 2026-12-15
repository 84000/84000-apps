# Rule catalogue: pre-ingest analysis (v3.3, 2026-12-14)

Shared by the pre-ingest and ingest skills. Each rule has an ID (cited in reports and in Claude's Word comments), a class, how it is detected, and what Claude does. Implemented by the v3 scripts (`scripts/run_preingest.sh`). Runs: `findings/toh60_inspection_v2.md` (rules v2), `findings/sample_inspection_v1.md` (rules v3, template sample).

**v3.3 changes (Celso, 2026-12-14): Toh-variant works** (one work under several Tohs, e.g. Toh 772 / 907). Full specification: `design/toh-variant-works.md`. New rules F-TOHLIST, F-SRCDESC, F-FOLIOVAR (fix), C-SRCDESC, C-FOLIOVAR (flag), S-TOHVAR (critical); N-FRONT and N-FOLIO extended. These are the only Toh-variant rules.

**v3.2 changes (Celso, 2026-11-25):** two critical glossary term-cell rules needed by the glossary staging import: **G-TRANS** (one term per Translation cell) and **G-ALT** (Alternatives must be variants of the translation). Detail and examples in `schema/glossary-conventions.md`. Other glossary content is still validated in staging, not here.

**v3 changes (template sample, 2026-11-24):** the complete Word template → annotation mapping now lives in `schema/template-mapping.md`. New normalise rules for paragraph styles, lists, tables, heading levels, small caps, hyperlinks and symbols; new flags C-TEMPLATE, C-HEADTAG, S-HEAD1, S-TOH (critical), C-STYLE, C-TITLE (non-critical); new ingest comment I-LINK. See *Changelog*.

**v2 changes (Celso's review of `toh60_preingest_v1`, 2026-11-17):** `<q>`, `<break>` and well-formed `<Reference Toh …>` tags are converted at ingest and no longer flagged; sponsorship placeholders are non-critical; italics are never flagged; glossary authority/name/definition checks move to post-ingest staging; a blank Tibetan cell in the glossary is valid.

**Classes**
- **fix**: formatting; Claude applies a Word tracked change and lists it in the change list.
- **fix+flag**: obvious error; tracked change *and* a comment explaining it.
- **flag**: context; comment only, text untouched; non-blocking.
- **critical**: comment only; **blocks ingest** until resolved in Word.
- **normalise**: handled silently at ingest, no change in the document (to avoid thousands of trivial tracked changes).
- **ingest comment**: created at ingest as a non-critical database comment (not in the Word document).
- **staging**: not checked in pre-ingest; validated post-ingest in the staging tables.

Comment prefix: `[Claude · <kind or CRITICAL> · <RULE>]`. Author: **Claude Digital Editor Agent** (initials CDE).

## Formatting (fix)

| ID | Detects | Fix | Scope |
|---|---|---|---|
| F-HEAD2 | Chapter / Prologue / Epilogue heading (pattern `Chapter N[: …]`, Heading2 paragraph style, or `Heading 2 Char` run style) whose paragraph style is not Heading2. v3: chapter headings only (not sub-headings, not the body title) | Paragraph style → Heading2 (`w:pPrChange`) | translation |
| F-LIST | Paragraph of a list (Word numbering or List Paragraph) without the List Paragraph style | Style → ListParagraph | ingest scope |
| F-FOLIO | Folio marker `[F.n.a.]` with an extra period | Delete the period | ingest scope |
| F-TOHLIST (v3.3) | Toh-variant work: the *Canonical Reference* Toh list not in the form `Toh 772, Toh 907` (ascending, comma-separated, one paragraph): `Toh 772/907`, `Toh 772 and 907`, one Toh per paragraph, … | Rewrite as `Toh 772, Toh 907` | Canonical Reference |
| F-SRCDESC (v3.3) | Toh-variant work: two or more source descriptions run together in one paragraph | Split into one paragraph per description (tracked paragraph break). Always applied | Canonical Reference |
| F-FOLIOVAR (v3.3) | Toh-variant work: a folio marker not in the variant form `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (x = lowest Toh). Variant taken from the Toh or letter in the marker, else from the variant folio range containing the folio | Rewrite in the variant form | translation body |
| F-INVIS | U+FEFF (BOM) or U+200B (zero-width space) | Delete | ingest scope, bibliography, glossary cells |
| F-APOS | Straight apostrophe `'` | → `’` (U+2019; house style, including Tibetan ’a) | ingest scope, bibliography, glossary Wylie |
| F-SPACES | Two or more spaces inside a term | → one space | glossary Wylie / Sanskrit / Translation |
| F-TRAILCOMMA | Trailing comma after the last Wylie variant | Delete | glossary Wylie |
| F-STDDEF | Definition exactly “Standard definition” | Add final period | glossary Definition |
| F-SPACE | Missing space at a word boundary (`inThe`, `ofThe`, …) | Insert space | glossary Definition |
| F-CELLBREAK | A term split across paragraphs within one glossary cell (e.g. `mtshan` / ` med`) | Merge the paragraphs (tracked paragraph-mark deletion). v3.3: a line ending in a comma or semicolon is a list of variants, one per line (`lha’i rgyal po,` / `lha’i dbang po`): merged with a space after the comma; F-TRAILCOMMA then checks only the cell's last line | glossary Wylie / Sanskrit / Translation |

## Obvious errors (fix+flag)

| ID | Detects | Fix |
|---|---|---|
| O-TITLE | An italic capitalised form whose spelling differs **only by diacritics** from a title spelling used ≥3 times elsewhere in the document (at least one occurrence classified as a title). Toh 60: Śīkṣāsamuccaya, Sikṣāsamuccaya → Śikṣāsamuccaya | Replace with the dominant form |

## Context (flag, non-blocking)

| ID | Detects |
|---|---|
| C-STANZA | Verse `line-group` whose line count is not 4 (merged/split stanza?) |
| C-VERSE | One-line `line-group` (prose styled as verse?) |
| C-CITE | Citation query (e.g. a Toh number that does not match the named work) |
| C-SPONSOR | Sponsorship placeholder: `[Sponsor…]` in square brackets. Comment: “Sponsorship placeholder. Sponsors may be confirmed shortly before publication: the digital editor applies the sponsorship text before publication.” Ingested as-is |
| C-STYLE (v3) | A paragraph style with no mapping (e.g. Word's Quote): imported as a plain paragraph. One comment per style, on its first use |
| C-SRCDESC (v3.3) | Toh-variant work: a Toh with no source description, a description not of the form `Degé Kangyur, vol. N (section, letter), folios A–B`, or one whose volume / folio range does not match that Toh's work-level `folio_annotations` row. That Toh's current source description is kept at ingest |
| C-FOLIOVAR (v3.3) | Toh-variant work: the translation body has folio markers for only some of the variants. One comment on the **first folio marker** of the translation body, reminding the digital editor to add the markers for the other Toh(s) (`[Fy.n.a]` …), preferably in the editor after the ingest, or in the document before it. **Ingest is still approved** |
| C-TITLE (v3) | Title slots in *List of Titles* still holding the template labels (“Main Title English”): not imported. One comment listing them, as a reminder for the digital editor (decided). More than nine title lines: the extra lines are not imported |

**Italics are never flagged** (see N-ITALIC).

## Critical (blocks ingest)

| ID | Detects |
|---|---|
| C-PLACEHOLDER | Placeholder text other than sponsorship: `XXX…`, `[TK]`, `{TK…}` |
| C-TEMPLATE (v3) | Template text left in the document: bracketed instructions (`[Please …]`, `[List …]`, `[Insert …]`, …), the “Acknowledgement template …” line, role placeholders `TRANSLATOR`, `EDITOR(S)`, `COPYEDITOR`, `TECHNICAL EDITOR` |
| C-REF | **Malformed** `<Reference …>` tag (see N-REF). In passages and in glossary definitions |
| C-QUOTE | Malformed `<q>…</q>`: unpaired opening or closing tag, nested tags, or a quotation never closed |
| C-HEADTAG (v3) | `<level N heading>` anywhere but the start of a paragraph |
| C-MARKUP | Any other unknown tag in angle brackets (`<…>`), or a malformed milestone in square brackets (`[F…]` / `[B…]` that is not a folio or bampo marker). Ordinary editorial square brackets are **not** flagged. v3.3: also a folio marker in a Toh-variant work that cannot be assigned to a variant (F-FOLIOVAR) |
| S-HEAD1 (v3) | Unknown Heading 1 after the front matter has begun (its content would not be imported) |
| S-TOH (v3) | The *Canonical Reference* Toh differs from the target work |
| S-TOHVAR (v3.3) | Toh-variant work: the Tohs listed in the *Canonical Reference* are not all merged on the target work in the **live** database: production `works.toh` (e.g. `toh772,toh907`) does not hold exactly the listed Tohs |
| G-STRUCT | Glossary cannot be parsed: a table without **seven columns** or a row without seven cells; a glossary table not preceded by a Heading 1 named **terms**, **people**, **places** or **texts** (`texts` may be omitted); a duplicated or missing (terms/people/places) table heading; or a Chinese column that mixes Chinese and Pali |
| G-TRANS (v3.2) | A glossary **Translation** cell (5th column, all tables) holding more than one term, separated by a comma or semicolon (`verse, stanza`). Comment asks the editor to move the extra term to **Alternatives** (if it qualifies under G-ALT) or to add a **new row** cross-referencing the main entry (`stanza`, definition `See “verse.”`). A comma inside a single term (e.g. a text title) is not a separator |
| G-ALT (v3.2) | A glossary **Alternatives** term (7th column) that is not a matching variant of the translation. Allowed: etymologically related forms (`leapt` → `leap`, `leaped`; not `leap` → `jump`), a repetition of a term in the row's Sanskrit or Tibetan field, or a change of word order (`asura lord` → `lord of asuras`; not `king of asuras`). Comment asks the editor to remove the term and add a **new row** referring to the main entry (`king of asuras`, definition `See “asura lord.”`). Checked by Claude, not by a script |
| (planned) S-STRUCT | Other unparseable structure: endnote reference without note, folio gap or reversal, folio markers outside the canonical folio range (v3 reports the range check in *Checks*; not yet a flag) |

## Normalise at ingest (no document change, no flag)

The full mapping, with examples and the status of each annotation shape, is in `schema/template-mapping.md`.

| ID | What |
|---|---|
| N-SPACER | Empty / tab-only spacer paragraphs are dropped |
| N-TABS | Leading tabs and repeated spaces in body text are collapsed |
| N-RUNS | Run fragmentation is merged (`merge_runs.py`, no rendering change) |
| N-ZONES (v3) | Ingest starts at H1 **List of Titles**; the team / categories / keywords tables before it are ignored. Bibliography and Glossary sections are skipped (separate steps), not a stop: an Appendix after them is ingested |
| N-FRONT (v3) | List of Titles: nine fixed slots → `titles` (type, language per slot); Additional Titles → `eft:otherTitle`; Canonical Reference → Toh check (S-TOH) + `folio_annotations.source_description` (row with the work's `work_uuid` and `annotation_type` = `work`; replaces the old value); Tantra checkbox → `works.restriction`. **v3.3 Toh-variant work:** Toh check against `works.toh` (S-TOHVAR); each source description written to its own Toh's work-level row (`toh` = `772`, `907`, …) |
| N-HEADING (v3) | Heading *n* → header passage with `heading` `[{"heading-level":"h{n+1}"},{"heading-type":"section-title"}]`; the heading outline gives `parent` / `xmlId`. Body title: 1st paragraph `body-title-honorific`, 2nd `body-title-main` (both h2) in one passage. Placeholder headings dropped |
| N-HEADLEVEL (v3) | `<level N heading>` at the start of a paragraph: tag removed, paragraph treated as Heading N (`h{N+1}`) |
| N-STYLE (v3) | Paragraph styles → block annotations: Verse → `line-group` + `line`s; Block → `blockquote`; Block-Verse → `blockquote` + verse; Mantra → `indent`; Mantra-Block → `indent` + `blockquote`; Mantra-Block-Verse → `indent` + `blockquote` + verse; Trailer → `trailer`. Verse: one `line-group` per paragraph (hard return), one `line` per soft-return line, lines joined by one space, each line span including its trailing space |
| N-LIST (v3.1) | Consecutive list paragraphs → one passage: `list` > `list-item`s, nested `list` (`{"nesting": k}`) inside the parent item for deeper Word levels. `list` content `[{"list-spacing":"horizontal"},{"list-item-style": …}]`: Word bullets → `dots`, numbers → `numbers`, letters → `letters`, Roman numerals → `roman_numerals` (on the `list`, not the items). Word's numbers are not put in the text |
| N-TABLE (v3) | A table (body, back matter, endnote) → one passage: `table` > `table-body-row` > `table-body-header` (first row) / `table-body-data`, cells joined by one space |
| N-PARA (v3) | `paragraph` spans only when a passage holds more than one paragraph (endnotes with several paragraphs) |
| N-SMALLCAPS (v3) | Small caps → Unicode small capitals in the text (`ᴄᴇ`) + `span` `[{"text-style":"small-caps"}]` |
| N-BOLD (v3.1) | Bold → `span` `[{"text-style":"text-bold"}]` (Toh 1183 1.1.7); underline → `span` `[{"text-style":"underline"}]` (Toh 354 n.18). Bold inside headings and table header rows is ignored |
| N-LINK (v3; v3.3 standard, Celso 2026-12-15) | Hyperlink → `link` `[{"href": url#anchor}]`. **A link to an 84000 text** (`84000.co`, `read.84000.co`, `read.84000-translate.org` `/translation/tohN[#xmlId]`): when the target work is found in the target database (by its work-level `folio_annotations` Toh) → `internal-link` `[{"href":"/translation/tohN"},{"uuid":<work>},{"type":"work"},{"subtype":"translation"},{"toh":"tohN"}]`; when it names a passage that is found → `internal-link` `[{"href":"/translation/tohN#xmlId"},{"uuid":<passage>},{"type":"passage"},{"subtype":<passage type>},{"toh":"tohN"},{"same_work":…}]`; otherwise the `link` stays with the original href. Shapes as stored (`stack-annotation-round-trip.spec.ts`: il-work, il-other-work) |
| N-FOLIO (v3) | Folio / bampo markers become `mention` points **only in the translation body** (chapters, colophon); in the front matter and notes they stay as text (decided). **v3.3 Toh-variant work:** `[Fx.n.a]` → `mention` with `toh` = the variant's Toh (`toh772`) and `uuid` = the folio in that variant's volume; likewise `[Fy…]`, `[Fz…]` |
| N-SYM (v3) | Word symbol characters (`w:sym`, Wingdings F0E0) → Unicode (→). Page breaks ignored |
| N-ABBR | `sigla<TAB>expansion` → `abbreviation` span (sigla + space) + `has-abbreviation` span, label `""` |
| N-QUOTE | Well-formed `<q>…</q>`: both tags deleted; a `blockquote` span (`[]`) covers the enclosed text, offsets computed after the tags are removed. If a pair spans several paragraphs, one span per passage |
| N-BREAK | `<break>`: deleted; written as a `leading-space` point annotation (`[]`, at offset 0) on the following passage |
| N-REF | Well-formed `<Reference Toh N [note]>`: becomes a pending-link comment (I-REFLINK), then the whole tag is deleted. **Standard form:** `<Reference Toh ` + a Toh number (`3682`, `1-6`, `3682a`, …) + optional free note + `>`. Pattern: `<Reference Toh (\d+[a-z]?(?:-\d+[a-z]?)?)(?:\s+([^<>]*?))?\s*>` |
| N-ITALIC | Italics are classified automatically (Sanskrit, Wylie, Pali, inline title, emphasis, …). English emphasis is a `span` with `[{"text-style":"emphasis"}]`, the **default**; `distinct` is treated as **equivalent**. **When the classification is in any doubt, the italic becomes `span` `[{"text-style":"emphasis"}]`.** No comment is raised |

## Ingest comments (non-critical database comments created at ingest)

| ID | What |
|---|---|
| I-REFLINK | For each well-formed `<Reference Toh …>` tag. **Anchor:** a `comment` annotation over the full word immediately preceding the `<` (without surrounding punctuation). **Check** the target work's `works.publicationStatus`. **Not published** → tags `{pending}` (Celso, 2026-11-25; was `{claude, pending}`); content gives `target: "toh3682"` and `text: "Reference Toh 3682 F.111.a"`. **Published** (`1` or `1.a`) → tags `{claude}`; same `target` and `text`, plus “This text is published. Activate the link from the editor with a mention.” **No `works` row** → treated as not published, plus “No work found for this Toh number; check the reference.” When the tag is deleted, the space before it goes too |
| I-LINK (v3; v3.3, Celso 2026-12-15) | Only for a hyperlink that points to a **specific 84000 passage** (`…/translation/tohN#xmlId`). Anchor: the link span. Content: “MARKUP: convert this link to a mention”, the target Toh and passage xmlId, and the href. Tags `{pending}`. A link to a whole text gets no comment (N-LINK makes it an `internal-link`) |

Reference tags in **glossary definitions** follow I-REFLINK in the glossary staging step.

## Post-ingest staging (not checked in pre-ingest)

| Former ID | Check |
|---|---|
| G-AMBIG, G-NEW, G-PROBABLE | Assigning each row to an authority (existing, ambiguous, or new) |
| G-XTYPE | Same entry in two tables |
| G-DUP | Same Tibetan + translation entered twice |
| G-NODEF | Row without a definition |
| G-SKT, O-SKT | Bracketed or near-miss Sanskrit forms vs the authority headword |
| (E3) | New Sanskrit/Wylie variants as `names` on existing authorities |
| (E4) | `translationMain` / `translationAlternative`. **v3.2:** settled by the document once G-TRANS and G-ALT pass: Translation → `translationMain`, each Alternative → `translationAlternative` |
| (E5) | Standard-definition markers vs the authority definition; `definition_rend`. v3: the parser recognises the template's variants “Standard definition.”, “use standard definition”, “use standard” (→ standard only) and “… + use standard definition” (own text + standard: `appendWithStandard`?) and records them as `standard_definition` = `only` / `appended` |
| (E6) | Linking related entries with `glossary_edges` (incl. `See “…”` cross-reference rows created for G-TRANS / G-ALT) |

## Glossary notes (pre-ingest)

- Pre-ingest checks the glossary **structure** (G-STRUCT) and the two **term-cell rules** (G-TRANS, G-ALT), and applies the mechanical fixes above. No authority matching. **No other glossary issues are flagged**: the rest is validated in staging.
- A **blank Tibetan cell is valid**. Empty rows (e.g. the template's blank `texts` table) are ignored.
- The **Chinese** column may hold **Pali** instead, provided it does so consistently: all CJK → `zh`; all Latin-script → `Pi-Ltn`; a mix → G-STRUCT.
- The template's glossary headings are **Heading 1** (`terms`, `people`, `places`, `texts`); the sample's explanatory text says “level 2 headings”. The parser expects Heading 1, as the template has it.
- G-TRANS and G-ALT are **flags, not fixes**: no tracked change; the editor moves terms or adds rows.

## Technical notes

- **Comments are never placed inside endnotes.** Flags about an endnote are anchored on the endnote's reference mark in the body text and start “In endnote n.X: …”. Tracked changes *inside* endnotes are fine.
- Tracked-change IDs start at 900001 to stay clear of existing IDs.
- Validation: the docx skill's `validate.py --original <src> --author "Claude Digital Editor Agent"` must pass. Its “Paragraphs: N → 11” line is a counting artefact; the real count is unchanged.
- Round trip (`verify_roundtrip.py`): accept all changes, re-convert, require identical passage labels, every text difference reproduced by the logged changes of that passage, and every original comment present.
- Paragraph styles are matched by **style name** (normalised: lower case, letters and digits only), so `Block-Verse`, `Block Verse` and `BlockVerse` are the same style.

## Changelog

**v3.3 (2026-12-14, Celso): Toh-variant works** (`design/toh-variant-works.md`)
- Variants ordered by Toh number; letters x, y, z.
- Canonical Reference Toh list in the form `Toh 772, Toh 907` (F-TOHLIST); all listed Tohs must already be merged on the target work in production `works.toh`, else S-TOHVAR (critical).
- One source description per Toh, one paragraph each (F-SRCDESC, automatic); missing, malformed or mismatched → C-SRCDESC (flag); each written to its own Toh's work-level `folio_annotations` row (N-FRONT).
- Folio markers `[Fx.n.a]` / `[Fy.n.a]` / `[Fz.n.a]` (F-FOLIOVAR); markers for only some variants → C-FOLIOVAR reminder on the first folio marker (ingest still approved); unassignable marker → C-MARKUP; `mention` `toh` and folio from the variant's volume (N-FOLIO).
- `passages.toh` stays null: differences between variants are explained in notes or comments and integrated by the digital editors after the ingest.
- Fix found on Toh 772 / 907: F-CELLBREAK merged a two-line Wylie variant list without a space, and F-TRAILCOMMA then deleted the first line's comma (`lha’i rgyal polha’i dbang po`). Variant lists now keep `, `; F-TRAILCOMMA checks the last line only.

**v3.3 ingest (2026-12-15, Celso)**
- Folio mentions in a Toh-variant work: `passage_annotations.toh` = the variant's Toh (`[Fx.105.b]` → `toh772`), so each mention shows only in that Toh's view; the reader displays `[F.105.b]`. **Only folio mentions** get a Toh; all other annotations are shared (toh null).
- 84000 links: `internal-link` to the work (or passage) when found, else `link` with the original href (N-LINK); I-LINK comment “MARKUP: convert this link to a mention” only for links to a specific passage.
- Pre-ingest re-runs on a vetted document do not add Claude's comments a second time.

**v3.2 (2026-11-25, Celso)**
- New critical glossary rules **G-TRANS** (one term per Translation cell; extra terms → Alternatives or a `See “…”` row) and **G-ALT** (Alternatives limited to etymologically related forms, repetitions of the Sanskrit/Tibetan, or word-order changes; others → a `See “…”` row). Needed by the glossary staging import.
- E4 (`translationMain` / `translationAlternative`) now follows from the document's columns.
- Checked by Claude during the analysis and added as Word comments; the scripts are not changed (Celso). The editor resolves the flags.

**v3.1 (2026-11-24, Celso's answers)**
- Lists: `list-item-style` `dots` / `numbers` / `letters` / `roman_numerals` from Word's list format, on the `list`; numbers no longer written into the text; `list-spacing` `horizontal` default; sub-lists `{"nesting": k}`.
- Bold → `text-bold` (was proposed `bold`); underline → `underline` confirmed.
- Source description → `folio_annotations.source_description` (`work_uuid` + `annotation_type` = `work`), replacing the old value.
- Confirmed: title-slot corrections, C-TITLE reminder, folio markers in the translation body only.

**v3 (2026-11-24, template sample `84000_Sample_text.docx`)**
- Complete template mapping documented in `schema/template-mapping.md`, checked against live draft data (Toh 307 tables, Toh 287 / Toh 1-1 lists, Toh 138 indent, Toh 287 small caps and deep headings).
- Normalise: N-ZONES, N-FRONT, N-HEADING, N-HEADLEVEL, N-STYLE, N-LIST, N-TABLE, N-PARA, N-SMALLCAPS, N-BOLD (proposed), N-LINK, N-FOLIO, N-SYM, N-ABBR.
- Flags: C-TEMPLATE, C-HEADTAG, S-HEAD1, S-TOH (critical); C-STYLE, C-TITLE (non-critical). Ingest comment I-LINK.
- Corrections to v2 behaviour: verse lines joined by a space (not a newline) with trailing-space line spans, as in the data; heading annotations now in the database shape (`heading-level` h{n+1}); `paragraph` span only for multi-paragraph passages; F-HEAD2 restricted to chapter headings; F-LIST covers all list paragraphs; Bibliography no longer stops the conversion; page breaks are no longer line breaks; “Chapter N” without a title is recognised.
- Staging: standard-definition variants recorded (E5).

**v2 (2026-11-17, Celso)**
- `<q>…</q>` → `blockquote` span at ingest (N-QUOTE); only malformed tags are flagged (C-QUOTE).
- `<break>` → `leading-space` at ingest (N-BREAK); C-BREAK retired.
- Well-formed `<Reference Toh …>` → pending-link comment + tag deleted (N-REF, I-REFLINK); C-REF covers malformed tags only.
- Sponsorship placeholder → non-critical C-SPONSOR; C-PLACEHOLDER covers other placeholders.
- Italics: auto-classified; `emphasis` default; doubt → `emphasis`; never flagged (N-ITALIC); C-ITALIC retired.
- Glossary: structure check G-STRUCT (critical); blank Tibetan valid; content checks moved to post-ingest staging.

**v1 (2026-11-16)**: first catalogue, run on Toh 60.
