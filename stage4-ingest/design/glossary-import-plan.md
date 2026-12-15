# Glossary import: plan (draft, 2026-11-24)

Builds on Jeff's outline (2026-11-24):
1. a staging table modelled on `glossaries`;
2. a skill that processes the Word glossary;
3. authority assignment per row;
4. name validation and `name_uuid`;
5. definitions compared and sorted against the standard definitions;
6. “use standard” linked to the standard definition, or, where there is none, a definition copied from another publication if feasible.

It also builds on the project docs: `schema/glossary-conventions.md`, `design/two-skill-design.md` (skill 3), `rules/formatting-rules.md` (post-ingest staging rules), `findings/apply-work-edits-capabilities.md`, and the v1 matcher run on Toh 60 (`findings/toh60-docx-inspection.md`).

**Scope:** writes only to Celso's **local** database (see `claude/README.md`). Production is read-only; the facts below were read from production.

---

## Facts that shape the plan (production, read-only, 2026-11-24)

| Fact | Consequence |
|---|---|
| `glossaries` has FKs to `authorities`, `names` and `works` (all NOT NULL), and statement triggers that touch the work's draft status | Staging cannot carry those FKs while rows are unresolved. Enforce them at **promotion**, with the same checks |
| **`stg_glossaries` already exists**: same columns as `glossaries`, `authority_uuid` / `name_uuid` / `work_uuid` nullable, 0 rows | Reuse it (or its shape) for the name level. Ask who uses it before adding columns |
| `migration_glossaries`, `migration_glossaries_import`, `migration_glossaries_import_names` (from the TEI migration) have `standard_definition`, `name_uuid_status`, `matched_authority_*` | Prior art for the same workflow; reuse the column ideas |
| DB functions exist: `create_glossary_entry`, `insert_name`, `find_name_uuid`, `get_authority_definition`, `get_authority_names`, `audit_glossary_terms`, `process_glossaries` | Read their definitions before writing new SQL; promotion may simply call `create_glossary_entry` |
| Studio `apply-work-edits` has `upsert-glossary-entry` (entries + authorities in one transaction) | Candidate promotion path (writes **live** entries, so only after validation) |
| **Only 288 of 37,386 authorities (0.8%) have a standard definition** (`authorities.definition`) | Step 6's fallback is the normal case, not the exception |
| `definition_rend` on `translationMain` rows: `incompatibleWithStandard` 54.6k (own definition), `overrideWithStandard` 9.7k (standard), `prepend`/`appendWithStandard` 259 | Vocabulary for step 5 |
| **5,355 live rows are `overrideWithStandard` with no own definition and no standard** | They display no definition today. Out of scope for import, but the same gap will recur. Worth a report |
| The same authority often has its own definitions in many works (e.g. *dharmadhātu* 81, *skandha* 75) | Step 6's “copy from another publication” is feasible for most established terms |

---

## Proposed pipeline (skill 3: glossary import)

### 0. Preconditions

- The vetted .docx (pre-ingest done; G-STRUCT passed).
- The target work exists locally.
- Passages are ingested first, so step 9 can check terms against the text.

### 1. Staging tables (two levels)

A Word row is **one entry with several names**, while `glossaries` is one row **per name**. So stage at both levels:

- **`stg_glossary_entries`**: one row per Word row. It holds:
  - batch id, work, table type (`term` / `person` / `place` / `text`) and the Word row id (`term-12`);
  - the raw cells, kept as written;
  - the parsed definition and its standard marker (`only` / `appended` / none);
  - the authority decision: `status`, `authority_uuid`, candidates as JSON, evidence, decided by, decided at;
  - definition decisions: `definition_rend` and `definition_source` (own / standard / copied-from glossary uuid);
  - `glossary_xmlId`;
  - any Word comments on the row.
- **`stg_glossaries`** (existing shape): one row per name, the future `glossaries` row. Add workflow columns: `entry_id`, `language`, `content`, `name_status` (`existing` / `new-variant` / `conflict`), `issues`.
- Constraints: **check, don't enforce**. Unresolved rows may be null; promotion requires every FK to resolve, valid controlled values, exactly one `translationMain` per entry, and a unique `xmlId`. Reuse `glossaries`' check logic, not its FKs.

### 2. Parse and normalise (extends `glossary_parse.py`)

- Split comma-separated variants.
- Normalise:
  - BOM and zero-width characters;
  - soft hyphens;
  - curly apostrophes in Wylie;
  - multiple spaces;
  - cells split across paragraphs.
- Assign languages:
  - Tibetan → `Bo-Ltn`;
  - Sanskrit → `Sa-Ltn`;
  - Chinese → `zh`, or `Pi-Ltn` when the column is used for Pali (G-STRUCT);
  - Translation / Alternatives → `en`.
- `attestation` from the Skt Source code (AS / AO / AD / AA / RP / RS; blank → `sourceUnspecified`). Bo-Ltn → `attestedSource`.
- `content_transformed` (Tibetan Unicode) for Bo-Ltn via the Studio `transliterate` tool.
- Definition → HTML (`<p class="definition">`, italics/foreign spans as in existing definitions). Record any `<Reference Toh …>` tags for I-REFLINK.

### 3. Authority assignment (`glossary_match.py`, v1 algorithm)

- Candidates from `names`: same language, case-insensitive, **soft hyphens stripped on the DB side**.
- Rows with no Tibetan match on Sanskrit / Chinese / Pali.
- Score: Tibetan +3, Sanskrit +2, English +2, classification +1.
- Status:
  - `matched` (auto-accepted);
  - `probable` (confirm);
  - `ambiguous` (choose);
  - `new` (approve creation of authority + classification + names).
- Toh 60 v1 baseline: 258 / 108 / 47 / 449.
- Also flag:
  - duplicate entries within the document (G-DUP);
  - the same entry in two tables (G-XTYPE);
  - a type mismatch with the authority's classification;
  - likely **duplicate authorities in the database** (ties with identical evidence). Report these for merging; don't merge in this step.

### 4. Name validation → `name_uuid`

For each staged name, once the entry's authority is set:
- the name exists **under that authority** → reuse its `name_uuid` (`existing`);
- it exists only under **another** authority → `conflict` (wrong authority, or a homonym);
- it exists nowhere → `new-variant`. Create with `insert_name` after approval (E3).

Also check near-misses against the authority's names (edit distance ≤ 2, diacritics folded). Those are likely typos (O-SKT: *dhāyana* → *dhyāna*): flag them, never auto-correct.

### 5. Definitions: compare and sort

Classify each entry's Word definition:

| Word definition | Standard exists | → `definition_rend` / definition |
|---|---|---|
| “Standard definition.” / “use standard (definition)” | yes | `overrideWithStandard`, entry definition empty |
| “Standard definition.” | **no** | step 6 |
| own text + “use standard definition” | yes | `appendWithStandard` (own text kept) |
| own text + “use standard definition” | no | own text, `incompatibleWithStandard` + note |
| own text | yes | compare with the standard: near-identical → suggest `overrideWithStandard`; different → `incompatibleWithStandard` |
| own text | no | `incompatibleWithStandard`; candidate for a future standard |
| empty | — | G-NODEF (critical at promotion) |

Comparison: normalised text similarity (exact / near-identical / different), reported per entry.

### 6. “Use standard” with no standard definition

This is the common case (99% of authorities have no standard). In order of preference:

1. **Copy an entry definition from another publication** of the same authority. Candidates come from `glossaries` rows of other works (prefer published works; then the most frequent wording; then the most recent). The **source work and glossary uuid are recorded** (`definition_source`). The row is marked for **editor approval**, never silent.
2. Or **propose promoting** that wording to the authority's standard definition (`authorities.definition`). This is an editorial decision with library-wide effect, so it is only proposed.
3. Otherwise, leave it empty and flag it (G-NODEF).

### 7. Other per-entry decisions

- **`termType`:** the first rendering in Translation is `translationMain`; further renderings and Alternatives are `translationAlternative` (E4; confirm).
- **`glossary_edges`** for related entries (E6; e.g. Toh 60 `term-11` / `term-12`, which Konchog's comment links).
- `glossMode` `match`, `verified` `false`, `glossary_xmlId` `{work xmlId}-{n}`, `xmlId` `{glossary_xmlId}/{lang}/{k}`.

### 8. Review and decisions

- Review sheet per batch (status, candidates, evidence, notes, empty `editor_decision`) → decisions written back to staging.
- Comments:
  - Word comments on glossary rows (e.g. Konchog Norbu's “Markup:” notes);
  - `<Reference Toh …>` in definitions (I-REFLINK);
  - copied-definition provenance.

  These become database comments (author lookup, Claude account fallback), on the glossary entry (`comments.entity_type` supports glossary entries).

  **This import is the only place Word comments on glossary rows are written** (Celso, 2026-12-02): the passage ingest (skill 2) skips them for every work and lists them as deferred.
- **Blocking at promotion:** unresolved `ambiguous`, unapproved `new`, `conflict` names, an empty definition, a missing `translationMain`.

### 9. Check against the translation (suggested addition)

Once passages are ingested, check that **every entry's English rendering occurs in the translation**, and count occurrences.
- This is what Konchog's Toh 60 comments are about: “only appears in the plural”, “one instance doesn't match this definition”.
- Zero hits or variant-only hits are flagged.
- It also prepares the **glossary-instance** annotation pass, which comes after promotion.

### 10. Promotion

On the local database, in one transaction per batch:
- create the approved authorities, classifications and names;
- insert `glossaries` rows;
- insert the edges and comments.

Path: `create_glossary_entry` / direct SQL, or Studio `upsert-glossary-entry`. Decide after reading both. The batch must be idempotent (keyed on `glossary_xmlId`) and reversible (delete by batch).

### 11. QA report

Read the batch back from `glossaries`:
- counts by status and type;
- every staged entry promoted, FKs resolved;
- one `translationMain` per entry;
- definition sources (own / standard / copied);
- new authorities and names created;
- duplicates found in the authority file;
- the term-in-text results.

---

## Questions for Jeff / Celso

1. **Staging location:** reuse `stg_glossaries` (who else uses it?) or create `stg_glossary_entries` + `stg_glossary_names`?
2. **Auto-accept:** may `matched` rows be accepted without review?
3. **New authorities:** who approves them, and what headword / headword language (Sanskrit if present, else Wylie)?
4. **Copying definitions:** acceptable, with provenance recorded and approval required? Prefer published works only?
5. **Promoting to standard:** should a widely shared definition be proposed as the authority's standard?
6. **Own text + “use standard”:** `appendWithStandard` or `prependWithStandard`?
7. **`termType`:** first rendering = `translationMain`?
8. **The 5,355 legacy rows with no definition shown:** separate clean-up report?
