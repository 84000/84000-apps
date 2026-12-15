# Glossary data model (observed) and ingest proposal

Surveyed 2026-11-16 from 84000 Production. Read-only notebooks: "Glossary inspection: schema survey", "…vocabularies", "…Toh 60 authority candidates". `glossary_edges` model confirmed by the developer 2026-12-10 (see *Glossary edges* below). Cross-references between entries: mentions, per the developer and the `84000-apps` code, 2026-12-10 (see *Links between entries*).

## Where glossary validation happens (decided, Celso 2026-11-17; extended 2026-11-25)

Glossary issues cannot be resolved from the narrow Word table. So:

- **Pre-ingest** checks the glossary **structure** (rule G-STRUCT) and the **two term-cell rules the glossary staging import depends on** (G-TRANS, G-ALT, added 2026-11-25), and applies the mechanical fixes (F-INVIS, F-APOS, F-SPACES, F-TRAILCOMMA, F-STDDEF, F-SPACE, F-CELLBREAK). It flags glossary rows only for obvious errors or ingest blockers. No authority lookup.
- **Ingest** loads the glossary rows into the **glossary staging tables** (`schema/glossary-staging.md`).
- **Post-ingest staging validation** does everything else: assigning authorities, checking names and new variants, comparing entries with the standard definition and setting `definition_rend`, `glossary_edges`, duplicates and type mismatches. Former open questions E3, E5 and E6 are settled there. **Other glossary issues are not flagged in pre-ingest.**

### Pre-ingest structure check (G-STRUCT, critical)

- Each glossary table has **seven columns**: Tibetan Wylie · Sanskrit · Skt Source · Chinese · Translation · Definition · Alternatives.
- Each table is preceded by a **Heading 1** named `terms`, `people`, `places` or `texts`. `texts` may be omitted. No duplicate or unknown headings.
- The **Chinese** column may hold **Pali** instead, provided it is used consistently in the document: all CJK → `zh`; all Latin-script → `Pi-Ltn`. A mix is a G-STRUCT flag.

### One translated term per Translation cell (G-TRANS, critical; Celso 2026-11-25)

Checked in every glossary table (terms, people, places, texts).

- The **Translation** cell (5th column) holds **exactly one** translated term. It must not list several terms separated by a **comma** or **semicolon**, e.g. `verse, stanza`.
- **Flag (critical):** one comment on the Translation cell, naming the extra term(s) and asking the editor to do one of:
  1. move the second term into the **Alternatives** column (if it qualifies under G-ALT), or
  2. add a **new row** for it that cross-references the main entry, with the definition `See “verse.”` (row `stanza`, definition `See “verse.”`).
- Example comment: `[Claude · CRITICAL · G-TRANS] The Translation cell must hold one term: “verse, stanza”. Move “stanza” to Alternatives, or add a row “stanza” with the definition: See “verse.”`
- Text only, no tracked change: the editor chooses the fix.
- A comma that belongs to a single term (e.g. inside a text title in the `texts` table) is not a separator. Claude judges this from context and does not flag it.

### Alternatives must be matching variants of the translation (G-ALT, critical; Celso 2026-11-25)

The **Alternatives** cell (7th column) may list several terms separated by commas. Its purpose is to give **strings for matching** to the entry, so each alternative must be a variant of the same word, not a different word. An alternative qualifies when it is one of:

| Qualifies | Example (Translation → Alternative) |
|---|---|
| **Etymologically related** to the English translation (inflection, spelling variant, derived form of the same word) | `leapt` → `leap`, `leaped` ✓; but `leap` → `jump` ✗ |
| A **repetition of a term in the Sanskrit or Tibetan field** of the same row | `bodhisattva` (in Sanskrit) as an alternative ✓ |
| A **change of word order** of the same words | `asura lord` → `lord of asuras` ✓; but `asura lord` → `king of asuras` ✗ |

- **Flag (critical):** one comment on the Alternatives cell, naming each alternative that does not qualify and asking the editor to remove it from Alternatives and add a **new row** that refers to the main entry, e.g. row `king of asuras`, definition `See “asura lord.”`
- Example comment: `[Claude · CRITICAL · G-ALT] “king of asuras” is not a variant of “asura lord”. Remove it from Alternatives and add a row “king of asuras” with the definition: See “asura lord.”`
- Reason: an etymologically distinct word must not link directly to the main term it is distinct from; it becomes its own entry pointing to the main one.
- **Detection:** checked by Claude during the analysis (no script). Word-order variants (same words ignoring case, plural *-s*, and *of*/*the*) and repetitions of a Sanskrit or Wylie variant in the row pass; the rest are judged for etymological relation. Text only, no tracked change.

G-TRANS and G-ALT **block ingest** because the staging import maps the Translation cell to one `translationMain` name and each alternative to a `translationAlternative` name of the same entry.

### Blank Tibetan is valid

Some entries come from a Sanskrit or Chinese source with no Tibetan, so a blank Tibetan Wylie cell is valid and is **not flagged**. In staging such rows are matched on their Sanskrit / Chinese (or Pali) forms.

## Tables

- **`authorities`**: the controlled entity. `uuid`, `xmlId` (unique, e.g. `entity-40452`), `headword`, `headword_language` (usually `Sa-Ltn`), `label` (e.g. `SKANDHA (phung po)`), `definition` (HTML), `definition_rich` (ProseMirror JSON).
- **`names`**: the labels of an authority. `uuid`, `authority_uuid` (FK, NOT NULL), `language` (`Bo-Ltn`, `Sa-Ltn`, `en`, `zh`, `Pi-Ltn`, …), `content`, `content_transformed` (Tibetan Unicode for Bo-Ltn, e.g. `ཕུང་པོ།`), `xmlId`, `internal`.
- **`glossaries`**: one row **per name per glossary entry per work**. `uuid`, `work_uuid`, `authority_uuid` (FK), `name_uuid` (FK), `glossary_xmlId` (legacy grouping of the rows of one entry, e.g. `UT22084-056-006-1545`; being replaced by `glossary_edges`), `xmlId` = `{glossary_xmlId}/{lang}/{n}`, `termType`, `attestation`, `definition` (HTML, on the main English row), `definition_rend`, `glossMode`, `verified`, plus denormalised `authority_xmlId`, `work_xmlId`, `name_xmlId`. **xmlIds are legacy TEI artifacts: do not rely on them** (developer, 2026-12-10); new rows still get them in the existing format while older code reads them.
- **`authority_classifications` → `classifications`**: entity type. `eft-term`, `eft-person`, `eft-place`, `eft-text` (also `eft-collection`).
- **`glossary_edges`** (parent_uuid, child_uuid → glossaries): **groups the rows of one entry** under its `translationMain` row (see below). Not cross-links between entries.
- `published_glossaries` / `published_glossaries_live`: publish snapshots. Not written by ingest.
- `comments` with `entity_type = 'glossary'`: comments on an entry, `entity_uuid` = its `translationMain` row (see `schema/comments-and-studio-write-path.md`).

### Glossary edges (confirmed by the developer, 2026-12-10)

- Purpose: find all the `glossaries` rows that belong with a top-level `translationMain` row. An optimisation of work the older functions did through xmlIds; **xmlIds will go away**, edges replace them for this.
- Every group has **one self-edge** (`parent_uuid = child_uuid`) on the top-level `translationMain` row. Every other row of the entry (Bo-Ltn, Sa-Ltn, zh / Pi-Ltn, `translationAlternative`) has an edge with that `translationMain` row as parent.
- So an entry with *n* rows has *n* edges.
- **The API maintains edges** when an editor adds, moves or deletes names (developer, 2026-12-10). An import writes them once, at promotion.
- `public.insert_glossary_edges_for_work(p_work_xmlid)` builds them for one work: it selects rows by `"work_xmlId"`, groups them by `"glossary_xmlId"` (the parent is the `translationMain` row; `min(uuid)` if there are several), and inserts with `on conflict do nothing`. It deletes nothing, and it relies on xmlIds, so new code should write edges from its own grouping (e.g. the staging entry) and use the function only as a cross-check while xmlIds last.

### Links between entries: mentions (2026-12-10)

Developer: avoid xmlIds; links are handled as in the `84000-apps` code. Read there (commit `144f07d`):

- The glossary definition editor has **mention authoring** (`lib-editing/.../stack/glossary-editor-extensions.ts`: `withMentionAuthoring`). An editor types `@` and picks a glossary entry.
- **`<span data-glossary-id="{glossary_xmlId}">` is legacy** (“the legacy cross-links”, `glossary-extensions.ts`): kept as stored markup, never created.
- A glossary mention item: `{ uuid: <new uuid>, entity: <glossaries.uuid of the target>, linkType: "glossary", isSameWork: true, displayText?: <label> }`. Following it opens `open:glossary:<entity>`. The label is not fixed: the editor resolves it from the target row's name on load (`data-access/.../glossary/batch.ts`, which also notes that mentions may target any `glossaries` row). Use the target entry's **`translationMain` row** as `entity`.
- Stored HTML, as `MentionSSR.renderHTML` + the glossary storage serializer write it (`GLOSSARY_DEFINITION_ALLOWLIST` accepts every attribute):

  ```html
  <p class="definition">See <span data-items="[{&quot;uuid&quot;:&quot;{item uuid}&quot;,&quot;entity&quot;:&quot;{target translationMain uuid}&quot;,&quot;linkType&quot;:&quot;glossary&quot;,&quot;isSameWork&quot;:true,&quot;displayText&quot;:&quot;verse&quot;}]" class="mention-container" data-type="mention"><a class="mention-link" type="mention" uuid="{item uuid}" entity="{target translationMain uuid}" entity-type="glossary" href="#" data-same-work="true">verse</a></span>.</p>
  ```

- **Not yet seen in production**: no glossary definition held a glossary mention on 2026-12-10. Derived from the code; check the first ones in the Studio (link shows, opens the target) before treating the shape as settled.

## Controlled values

| column | values (counts across the library) |
|---|---|
| `termType` (English rows) | `translationMain` 64k, `translationAlternative` 2.8k; null on Bo/Sa rows |
| `attestation` (Sa-Ltn) | `sourceUnspecified` 35k, `attestedSource` 5.5k, `attestedDictionary` 3.7k, `attestedOther` 2k, `reconstructedSemantic` 374, `reconstructedPhonetic` 310, `attestedApproximate` 37 |
| `attestation` (Bo-Ltn) | `attestedSource` 51k, null 16k |
| `glossMode` | `match` 146k, `marked` 16k, null 24k |
| `definition_rend` | null, `incompatibleWithStandard` 55k, `overrideWithStandard` 9.7k, `prependWithStandard`, `appendWithStandard` |
| `verified` | `false`/`true` (mixed case in legacy data) |

## Word template → glossaries mapping (proposal; final mapping in the staging step)

| Word column | → |
|---|---|
| table heading `terms`/`people`/`places`/`texts` | authority classification `eft-term`/`eft-person`/`eft-place`/`eft-text` |
| Tibetan Wylie (comma-separated; may be blank) | one `Bo-Ltn` name + glossaries row per variant, `attestation = attestedSource`. Blank → no Bo-Ltn rows |
| Sanskrit (comma-separated) | one `Sa-Ltn` row per variant. `attestation` from **Skt Source**: AS→attestedSource, AO→attestedOther, AD→attestedDictionary, AA→attestedApproximate, RP→reconstructedPhonetic, RS→reconstructedSemantic, blank→sourceUnspecified |
| Chinese | `zh` row, `attestation = attestedSource`; **or `Pi-Ltn`** when the document uses the column consistently for Pali |
| Translation (**one term**, G-TRANS) | one `en` row, `termType = translationMain` |
| Alternatives (comma-separated; variants only, G-ALT) | one `en` row per alternative, `termType = translationAlternative` |
| Definition | `glossaries.definition` on the translationMain row as `<p class="definition">…</p>`. “Standard definition.” and `definition_rend` are settled in staging (E5). `<Reference Toh …>` tags in definitions are handled there with the I-REFLINK rule. A cross-reference row's `See “…”` definition links to the main entry with a **glossary mention** inside the definition (see *Links between entries*), not with an edge and not with `data-glossary-id` (E6) |
| — | `glossMode = match`, `verified = false`, `glossary_xmlId = {work xmlId}-{n}` |
| — | **edges:** one self-edge on the `translationMain` row, one edge from it to each other row of the entry |

Each Word row must resolve to **one authority** (existing or new) before any `glossaries` rows are written. That is the job of the **post-ingest staging validation**, not pre-ingest.

## Matching algorithm (used in post-ingest staging validation)

Built and run in pre-ingest v1 (Toh 60); moved to the staging step in v2.

1. Parse rows (`scripts/glossary_parse.py`). Strip BOM/zero-width characters, collapse spaces, convert straight → curly apostrophes in Wylie.
2. Look up every Wylie, Sanskrit (and Chinese / Pali, for rows without Tibetan) variant in `names` (same language, case-insensitive). **Also strip soft hyphens (U+00AD) on the DB side.** Some names are stored as `pariṇāyaka­ratna`. The Toh 60 run did not yet do this, so a few probable rows would be matched.
3. Score each candidate authority (`scripts/glossary_match.py`): Tibetan +3, Sanskrit +2, English translation among the authority's English names +2, classification agrees with the table +1. (Scoring for rows without Tibetan to be tuned in staging.)
4. Status: **matched** (Tibetan + Sanskrit/none + English + type agree, single best), **probable** (clear best, partial evidence, or a tie resolved by usage ≥5×), **ambiguous** (ties: usually duplicate authorities), **new** (no shared Tibetan or Sanskrit name: create an authority).
