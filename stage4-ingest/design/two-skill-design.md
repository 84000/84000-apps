# Two-skill design (agreed 2026-11-16, revised 2026-11-17)

**Overarching policy:** Claude **flags, does not correct,** context-related issues. Claude may **correct obvious errors**, but every correction is also **flagged** in the updated Word document. The updated document then becomes the basis for ingest.

**Keep flags few (2026-11-17):** flag only what an editor must act on. Markup that ingest converts deterministically is not flagged, italics are never flagged, and glossary content is validated post-ingest in staging tables, not in Word.

---

## Skill 1: Pre-ingest analysis

**Input:** the translator's .docx (template), Toh number.
**Outputs:**
1. **Inspection report** (critical flags first, then errors and open questions).
2. **Updated .docx**: the vetted document that ingest will use. It carries:
   - all **original comments**, preserved with their authors, dates, anchors and replies;
   - Claude's **corrections** (formatting + obvious errors) as **Word tracked changes**, authored “Claude Digital Editor Agent”;
   - Claude's **context comments** (flags only, text unchanged);
   - a **change list** generated from the tracked changes.

**Status:** v2 built and run on Toh 60 (2026-11-17): 0 critical, 96 tracked changes, 25 comments; `findings/toh60_inspection_v2.md`.

**Issue types:**

| Type | Examples (Toh 60) | Claude's action |
|---|---|---|
| **Formatting**: known template/house-style problems with a deterministic fix | chapter headings missing Heading2 (24); malformed folio `[F.162.a.]`; spacer/tab paragraphs; BOM characters; multiple spaces; straight apostrophes in Wylie/bibliography; trailing commas; missing space “inThe”; “Standard definition” without period; list item styling | **Fix** as a tracked change (listed in the change list) |
| **Obvious errors**: unambiguous slips | “Śīkṣāsamuccaya” / “Sikṣāsamuccaya” → Śikṣāsamuccaya | **Fix + flag**: tracked change *and* a comment explaining the correction |
| **Context**: needs scholarly or editorial judgement | Toh 3862 vs 3861; stanza boundaries (12.60/12.61, irregular stanzas); prose styled as Verse (23.46); `[Sponsored by XXXXX]` (non-critical, applied before publication) | **Flag only**: Word comment, no text change |
| **Converted at ingest, not flagged** | well-formed `<q>…</q>`, `<break>`, `<Reference Toh N …>`; italics (doubt → `span` `[{"text-style":"emphasis"}]`) | Nothing in pre-ingest (listed in the report for information) |
| **Glossary content**: authority, names, definitions | authority ambiguity, new authorities, type mismatches, duplicates, `rūpa[dhatu]`, “Standard definition.” | **Not checked in pre-ingest.** Validated post-ingest in staging tables. Pre-ingest checks glossary **structure** and obvious errors only. A blank Tibetan cell is valid |

## Skill 2: Ingest

**Input:** the vetted .docx from skill 1 (tracked changes resolved; comments present).
**Outputs:**
1. **Upload** of passages + annotations into the database; the glossary into **glossary staging tables** (validated there post-ingest); bibliography into `bibliographies`.
2. **QA report.**
3. **All issues saved as database comments** (`comments` + `comment` annotations): the original Word comments, Claude's carried-over flags, ingest comments (e.g. pending reference links) and new QA findings.

**Conversions at ingest (decided 2026-11-17):**
- `<q>…</q>` → tags deleted, `blockquote` span over the enclosed text.
- `<break>` → deleted, `leading-space` point annotation on the following passage.
- `<Reference Toh N [note]>` → publication status of `tohN` checked; a comment over the full word preceding the tag (tag `pending` if the target is not published; a “published, activate the link with a mention” note if it is, status `1`/`1.a`); then the tag is deleted. Details: rule I-REFLINK in `rules/formatting-rules.md`.
- Italics → auto-classified; English emphasis and any doubt → `span` with `[{"text-style":"emphasis"}]` (`distinct` treated as equivalent); no comment.
- `parent` follows the heading outline in **every** section (see *Decisions (Celso)* below and `schema/data-conventions.md`).

`scripts/docx_ingest.py` v2 already produces these conversions in its draft payload (folio/bampo `mention`s and endnote uuids are resolved at ingest).

## Skill 3 (to design): Glossary staging validation

Runs on the staged glossary after ingest: assign authorities (existing / ambiguous / new), check names and new variants, compare against standard definitions and set `definition_rend`, `translationMain` / `translationAlternative`, `glossary_edges`, duplicates and type mismatches. Rows with no Tibetan are matched on their Sanskrit / Chinese forms. The v1 matcher (`glossary_match.py`, algorithm in `schema/glossary-conventions.md`) moves here.

---

## Decisions (Jeff, 2026-11-16)

1. **Tracked changes**: every Claude edit in the updated .docx is a Word tracked change. **Ingest refuses a document with unresolved tracked changes.**
2. **Critical flag**: a flag marked **critical** blocks ingest until it is resolved (the comment is marked done/resolved in Word). All other flags are non-blocking and travel into the database as comments.
3. **Original Word comments are converted into database comments** (may be revisited later).
4. **Comment author account**: **Claude Digital Editor Agent**, `auth.users.id` = **`97a09bad-0203-48a9-ac78-f82baa79caf9`**. Created by Jeff; the auth user and `user_profiles` row were verified 2026-11-16. Role set to **`reader`** by Jeff (least privilege: the account only signs comments). Claude uses only this UUID as `comments.user_uuid`; it never logs in as this account.

## Decisions (Celso, 2026-11-17: review of `toh60_preingest_v1`)

| # | Decision |
|---|---|
| B1 | `<break>` stays in the document, unflagged. Ingest removes it and writes a `leading-space` annotation. |
| B2 | `<Reference Toh N [note]>` in the standard form stays in the document, unflagged. Ingest checks the target's publication status, adds a pending-link comment (or a “published” note), and deletes the tag. Malformed tags are critical. |
| B3 | `<q>…</q>` → `blockquote` span at ingest; tags deleted. Not flagged when well-formed. |
| B5 | Introduction `parent` follows the heading outline: passages under the H1 “Introduction” → `-introduction`; after the 1st, 2nd … H2 → `-introduction-1`, `-introduction-2` …; each outline level adds a `-n` segment (after the 4th H3 in the 1st H2 section → `-introduction-1-4`). |
| Parent (all sections) | **All other sections follow the same scheme**: the heading levels (H1, H2, …) of the parent heading determine the outline. |
| B6 | `passages.toh` is filled **only** when a work has two distinct versions of a passage depending on the Toh variant (to be fine-tuned). Otherwise null. Toh 60 has one Toh variant → null. |
| E3–E6 | Deferred. Glossary authority assignment, name checks, comparison with standard definitions and `definition_rend` are applied in a staging table post-ingest. |
| Sponsor | A sponsorship placeholder (`[Sponsored by XXXXXX]`) is **non-critical**: a comment asks the digital editor to apply the sponsorship before publication. |
| Italics | Classified automatically; any doubt → `span` annotation with `[{"text-style":"emphasis"}]` (confirmed against existing data). No flags in the document. |
| Emphasis | `emphasis` and `distinct` are **equivalent** for now; `emphasis` is the **default** (it is what italics generate in the live editor). A semantic split may come in a later revision. |
| Glossary | No glossary flags unless an obvious error or an ingest blocker. Check: seven columns; Heading 1 tables `terms`, `people`, `places`, `texts` (`texts` optional). The Chinese column may hold Pali if used so consistently. **A blank Tibetan cell is valid** (entries sourced from Sanskrit or Chinese only) and is not flagged. |
| Word comment authors | Map the Word author to a database account **if the author can be found in the database**; otherwise author the comment as the Claude account and include the original author's name in the comment. |

## Comment conventions

- Prefix and tag: `[Claude · CRITICAL · F-xxx]`, `[Claude · corrected · F-xxx]`, `[Claude · context · C-xxx]`, `[Claude · glossary · G-xxx]`. The rule ID comes from the rule catalogue.
- Database tags: `claude`, plus `critical` / `corrected` / `context` / `glossary` / `qa`, plus `word-comment` for original Word comments, plus `pending` for unpublished reference links (I-REFLINK).
- Re-runs recognise Claude's own tagged comments and do not duplicate them.
- In the updated .docx, Claude's comments and tracked changes use the author name “Claude Digital Editor Agent” (initials “CDE”).

### Authorship of database comments

- **Claude's comments** (flags, ingest comments, QA findings): `user_uuid` = `97a09bad-0203-48a9-ac78-f82baa79caf9`.
- **Original Word comments** (decided 2026-11-17): look the Word author (e.g. Konchog Norbu) up in the database (`user_profiles`). **Found** → `user_uuid` = that person's account. **Not found** → `user_uuid` = the Claude account, and the content starts “Originally by {author}, {date}”. Either way the comment is tagged `word-comment`. Never guess between several possible accounts: an ambiguous match counts as not found.
- `resolved_by` is always the human who resolves the comment.
- **Word comments on glossary rows are out of scope for the ingest** (Celso, 2026-12-02), for every work: the glossary staging import (skill 3) writes them on the glossary entry. The ingest reports them as deferred.

### Which flags are critical

Critical means ingest cannot produce correct data until a human decides:
- **malformed or unknown markup**: a `<Reference …>` tag not in the standard form, an unpaired or nested `<q>`, any other unknown `<…>` tag or malformed `[F…]`/`[B…]` milestone;
- structure that cannot be parsed (a chapter heading that cannot be found, a section out of order, an endnote reference without a note, a folio sequence gap or reversal);
- a glossary that cannot be parsed (not seven columns, missing/unknown table headings, a Chinese column mixing Chinese and Pali);
- placeholder text in published matter **other than sponsorship** (`XXXX`);
- a work/Toh mismatch between the document and the target `works` row.

Everything else (sponsorship placeholder, irregular stanzas, citation queries like Toh 3862) is non-blocking. Italics, blank Tibetan cells and glossary authority questions are not flagged at all.

---

## Further refinements (adopted unless Jeff objects)

1. **Shared rule catalogue** (`rules/formatting-rules.md`): ID, detection, fix, class (fix / fix+flag / flag / critical / normalise / ingest comment / staging). Both skills read it, and the reports cite rule IDs. House-style rules are checked against the live 84000 policies (`read-policies`).
2. **Bibliography is inspected in pre-ingest; the glossary only for structure.** Ingest loads passages → glossary (staging) → bibliography.
3. **Ingest QA = round-trip**: read back, rebuild the text and diff it against the vetted .docx (with converted tags removed). Then check:
   - counts;
   - annotation bounds;
   - endnote references resolved;
   - folio continuity (Toh 60: 334 sides F.1.b→F.168.a, passes);
   - every `<q>`, `<break>` and `<Reference Toh …>` converted, none left in the text;
   - every Word comment carried over.
   (Glossary rows linked to authorities: checked in the staging step.)
4. **Dry-run mode** for ingest: full payload + QA report, no writes. This is the default during the current read-only phase.
5. **Provenance**: source file hash, skill version and run date in the reports and in the updated .docx properties. Versioned names: `toh60_preingest_v2.docx`, `toh60_inspection_v2.md`, `toh60_ingest_qa_v1.md`.
6. **Fidelity**: edit the .docx XML in place (styles, content controls, endnotes and comments preserved). Never regenerate the document.
