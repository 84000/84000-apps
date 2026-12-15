# Linear draft: glossary-instance matching in data-access

Draft, 2026-12-15, for the DEV team. Written against `84000-apps` main (2026-12-15). Related: DEV-979; Glossary Builder promotion (`84000/studio-glossary-builder`); plan `design/glossary-promotion-plan.md` step 3.

---

**Title:** Glossary-instance matching is available from data-access

## Context

Finding where a work's glossary terms occur in its text (to add `glossary-instance` annotations) is done by `eft glossary instances find` and `ops`, used by the `resolve-glossary-instances` skill. The logic is in the private CLI app (`apps/cli/src/glossary/instances/find.ts`, `ops.ts`, `files.ts`, `rejections.ts`, about 600 lines) and reads a downloaded snapshot (`raw/passages.jsonl`, `raw/glossary.jsonl`, `anchors.tsv`, `annotations/*`) plus a local rejections file.

The Glossary Builder's promotion needs the same matching right after a batch's entries are written: it promotes the entries through `applyWorkEdits` from `@eightyfourthousand/data-access`, and should then add the instances the same way. It cannot import the CLI, and a copy of the house rules in the builder would drift from eft's. Toh 60 (866 entries, 2,843 passages) is promoted and has no instances yet.

## What to build

Move the matching into `data-access`, with the CLI using it from there:

1. **A pure matcher**, e.g. `findGlossaryInstances(input, options)`, taking in-memory data instead of snapshot files:
   - `terms`: the work's entries (root uuid, English, alternatives, `glossMode`);
   - `passages`: uuid, label/anchor, type, content as stored;
   - `annotations`: the passages' existing `glossary-instance`, `inline-title`, `mantra` and foreign-`span` annotations (start, end, type);
   - `rejections` (optional): spans an editor rejected before, in the shape `rejections.ts` uses;
   - options: `many` (default 150), `only` (one entry).

   It returns the same `candidates` (with `flags`: `ambiguous`, `foreign`, `endnote`; terms flagged `common-word`, `many-hits`) and `summary` as `eft glossary instances find` today, and applies the same house conventions (whole words, case-insensitive, `en` + `alt` forms, soft hyphens, `s`/`es` plurals inside the span, possessive `’s` outside, no leading “the”, longest match wins, no overlap with existing instances, sheltered `inline-title` / `mantra`, skipped header / acknowledgment / abbreviation passages and the title line, endnotes included, `marked` entries skipped).

2. **A reader**, e.g. `readGlossaryInstanceInputs(client, workUuid)`, that loads those inputs for one work from the database (draft passages and annotations, the work's glossary roots) with the caller's client, paged.

3. **The edit builder and chunking** from `ops.ts`: candidates → `add-annotation` edits (`{ op: "add-annotation", passageUuid, kind: "glossary-instance", start, end, text, data: { glossary } }`), and `chunkEdits(edits, 50)` keeping a passage's edits together, ready for `applyWorkEdits`.

4. **The CLI** (`eft glossary instances find` / `ops`) keeps its commands and output files, but reads the snapshot into the new inputs and calls the data-access functions.

## Acceptance criteria

1. On the CLI's existing fixtures, `eft glossary instances find` and `ops` produce byte-identical `candidates.jsonl`, `summary.json` and ops files before and after the move.
2. `findGlossaryInstances` given the same data as a snapshot returns the same candidates as `eft glossary instances find` on that snapshot (a test builds both from one fixture).
3. `readGlossaryInstanceInputs(client, workUuid)` with an `editor.read` client returns the inputs for the work's draft; for Toh 60 it reads 2,843 passages and 866 terms. Nothing is written.
4. `chunkEdits` output, applied with `applyWorkEdits` (one call per chunk), adds the instances; a second run of find on the result proposes nothing for the spans just added.
5. The functions are exported from the package root and work in a browser bundle (no `node:` imports in the exported path).
6. A published `@eightyfourthousand/data-access` release includes them.

## Non-goals

- Writing anything: callers apply the edits with `applyWorkEdits`.
- Storing rejections in the database (callers pass them in; the CLI keeps its file).
- Changing the matching rules or the skill.

## Ships

`84000-apps` only; no database change. Publish a `data-access` release after merge.
