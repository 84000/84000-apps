# Glossary promotion: staging → `public` (Toh 60 first)

Draft, 2026-12-10 (updated 2026-12-11). Defines what “promoting a glossary batch to production” means. Built from the Toh 60 preflight (Jeff, 2026-12-10), the developer's answers on `glossary_edges`, cross-links and the write path, the `84000-apps` code (`144f07d`) and the `infra` migrations (`59a5baa`). Conventions: `schema/glossary-conventions.md`, `schema/comments-and-studio-write-path.md`, `schema/glossary-staging.md`.

**Jeff approved writing to `public` (2026-12-10). Celso approved all new authorities (2026-12-11).** Nothing has been written yet. Waiting for: **DEV-979** (classification on new authorities; Todo, Grant) and the Glossary Builder's **promote button** (`design/v0-request-2026-12-11-promote-batch.md`).

## Decisions

| Decision | By |
|---|---|
| Promotion is done by the **Glossary Builder**, calling `applyWorkEdits` from `@eightyfourthousand/data-access` with one `upsert-glossary-entry` op per entry. No promotion-specific studio operation. | developer, 2026-12-10 |
| New authorities get their classification through `upsert-glossary-entry` (`authority.new.classification`), once **DEV-979** ships (infra migration first, then `84000-apps`). | developer, DEV-979 |
| **No legacy TEI fields are written**: no name `xmlId`, no `authorities.label`, no `authority_classifications` xmlIds, no `glossaries` xmlIds or `verified`. Authorities still get their `entity-N` xmlId from `apply_glossary_save`. (Option a; supersedes Jeff's earlier “populate xmlIds”.) | Jeff, 2026-12-11 |
| Cross-references between entries are glossary mentions in the definition; edges group an entry's rows. | developer, 2026-12-10 |
| All 77 new authorities that share a name with an existing one stay new (no re-pointing): `findings/toh60-new-authority-overlaps.md`. | Celso, 2026-12-11 |

## Write path

`applyWorkEdits({ client, workUuid, ops, dryRun })` (`libs/data-access/src/lib/work-edits/apply-work-edits.ts`): plans every op against stored state before writing (a refused guard writes nothing), then commits the glossary group as **one save in one transaction** through `public.apply_glossary_save`. `dryRun` returns the plan without writing. It never throws; the result says what was written (`groups[].changes.entries`, `.authorities` with their assigned `xmlId`, `.rows`).

`apply_glossary_save` (`infra` `20261112200000_glossary_authority_create.sql`): inserts new authorities (next `entity-N` xmlId under advisory lock 922337), names, `glossaries` rows and `glossary_edges` (self-edge on the root + one per other row); enforces one root per entry, one authority per entry, definition on the root only; runs with the caller's rights (`editor.edit`). After DEV-979 it also inserts the new authority's `authority_classifications` row (new editor insert policy).

The Glossary Builder adds, outside `applyWorkEdits`: glossary comments, staging write-back and batch status. Request: `design/v0-request-2026-12-11-promote-batch.md`.

## 0. Preconditions (Toh 60 status)

| Check | Toh 60 |
|---|---|
| Blocker view v1.2 applied (`sql/20261210_glossary_blockers_v1_2.sql`) | done |
| `staging.glossary_promotion_blockers` returns 0 rows for the batch | 0 |
| Batch status `ready` | ready |
| Names unresolved / drifted since staging; authorities missing | 0 / 0 / 0 |
| Existing `public.glossaries` rows for the work; `glossary_xmlId` collisions | 0 / 0 |
| Overlaps: new authorities sharing a Bo/Sa name with an existing one | 77, **all approved as new** (Celso, 2026-12-11) |
| DEV-979 shipped | **no** (Todo) |
| Promote button built | **no** |
| Passages in production (for step 3) | 2,843; 0 glossary-instance annotations |

Promotion runs a **dry run first**; the dry run is the preflight.

## Counts (Toh 60, final after Celso's review)

| | |
|---|---|
| Entries promoted (rejected excluded: `place-55`) | 866 |
| `glossaries` rows (one per staged name; staged name uuid kept) | 2,180 |
| New authorities (`approved_new`), each with one classification | 516 |
| New names (`new_variant` + `approved_new`) | 1,167 |
| Existing names reused | 1,013 |
| Edges | 2,180 (866 self-edges + 1,314) |
| Cross-reference definitions rewritten as mentions | 6 |
| Comment sources: editor notes / entries with Word comments / with reference tags / copied definitions | 11 / 6 / 8 / 13 |

## 1. Promote

a. **One `upsert-glossary-entry` per non-rejected entry**, all in one `applyWorkEdits` call (dry run, then apply):

```jsonc
{
  "op": "upsert-glossary-entry",
  "entry": {
    "uuid": "<root staged name uuid>",          // the translationMain name
    "authority": "<authority_uuid>"             // accepted / matched
      // or { "new": { "uuid": "<pre-generated>", "headword", "headwordLanguage", "classification": "person" } }
    "names": [                                  // root first
      { "glossaryUuid": "<staged name uuid>", "language", "content",
        "contentTransformed" /* Bo-Ltn */, "termType" /* en */, "attestation" }
    ],
    "definition": "<definition_final or null>",
    "definitionRend": "<definition_rend>",
    "glossMode": "match"
  }
}
```

- `classification` from the entry's `table_type` (`term`, `person`, `place`, `text`).
- A name with `name_status = 'existing'` is matched to the stored name by language and content under the entry's authority; new names are inserted.
- The 6 cross-references carry their mention definition (step b).

b. **Cross-references (6):** the root definition is `See ` + a glossary mention + `.` (shape in `schema/glossary-conventions.md`), `entity` = the target entry's root uuid (known before the call):

   | Entry | → Target |
   |---|---|
   | person-12 Kauṇḍinya | person-11 Ājñātakauṇḍinya |
   | term-10 stanza | term-9 verse |
   | term-130 allusive words | term-129 allusive speech |
   | term-16 humanity | term-15 children of Manu |
   | term-168 prophetic teaching | term-167 prophecy |
   | term-21 goddess | term-20 apsaras |

c. **Comments**, after a successful apply: `public.comments`, `entity_type = 'glossary'`, `entity_uuid` = the root uuid, no annotation anchor, root and open, authored by the signed-in editor. Tags `{claude, glossary}` (plus `word-comment`, `pending` as applicable). One per source: `editor_note` (“Editor note:”), each Word comment (with its original author), each `<Reference Toh …>` tag (I-REFLINK content), copied-definition provenance (“Copied from Toh N, *Title*”), warning issues worth keeping (E-CORRECTED, E-NAMEREMOVED, G-TIBHITS override, G-PROPOSE-STD, G-DEFSAME 0.9–1.0).

d. **Staging:** write the created authority uuids back to `staging.glossary_entries.authority_uuid` and the new name uuids to `staging.glossary_names.name_uuid` (from the result); batch `status = 'promoted'`, `promoted_at`, `promoted_by`.

**Not written:** legacy xmlIds and labels (decision above), `authorities.definition` (standard-definition proposals stay comments), `published_glossaries*` (the publish step), anything for rejected entries.

## 2. Reconcile and report

Read back from `public` and compare with staging:
- rows per entry = staged names; 866 roots, one per entry; each with its self-edge;
- every FK resolves; 516 authorities, each with exactly one classification; 1,167 names;
- comments by source; definition sources (own / standard / copied / none);
- the 6 mentions resolve to roots of this work.

Report to `findings/toh60-promotion-report.md`, including `place-55`'s editor note (not promoted: the only occurrences of “Jambū River” are inside “Jambū River gold”).

**Studio check (Jeff):** open two or three entries, one cross-reference (link shows and opens the target; the first glossary-to-glossary mention in production), and a commented entry.

## 3. Glossary-instance annotations (separate step, after 2)

`passage_annotations` `type = 'glossary-instance'` (shape to re-check in `84000-apps` `libs/data-access/src/lib/types/annotation/glossary-instance*`). To settle first:
- whether the API or publishing already matches `glossMode = match` entries (do not duplicate);
- scope (translation body only?), longest match first, no overlaps, plurals and inflected forms;
- cross-reference entries that repeat the main entry's Tibetan/Sanskrit (e.g. `term-10` *stanza* and `term-9` *verse* share *tshigs bcad*, *tshigs su bcad pa*, *śloka*): match on English only?

Entries with no hits become `glossary` comments (term-in-text check).

## 4. Staging after promotion

Keep the batch, **frozen**, as the audit trail: who decided, copied-from rows, similarity, candidates, rejected entries. Staged name uuids = `glossaries` uuids, so the link is kept. Freeze with a trigger or RLS rule refusing updates to rows of a `promoted` batch. Review after Toh 60 is published (export to JSON and delete, or keep).

## Rollback (before publication)

`delete-glossary-entry` per entry through `applyWorkEdits` (removes rows, edges and this work's glossary instances), then delete the comments, and the authorities, classifications and names created (service role: no editor delete policy); set the batch back to `ready`.

## Open

1. **Celso:** should cross-reference entries keep the main entry's Tibetan/Sanskrit names (e.g. *stanza* repeating *verse*'s)? Matters for step 3, not for promotion.
2. **DEV-979** (Grant): ships the classification. Note for the issue: criterion 2 lists five values (`term`, `person`, `place`, `thing`, `text`), criteria 4 and 12 say “four”.
3. **Labels:** new authorities will have no `label`. Confirm nothing that matters still displays it (the authority search in the Glossary Builder does).
4. Glossary Builder promote button: `design/v0-request-2026-12-11-promote-batch.md`.
5. Glossary-instance details (step 3).
6. Developer FYI: two names have a Tibetan-script `xmlId` (*sha ma*, *nor skyong*).
