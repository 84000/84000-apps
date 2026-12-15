# Glossary Builder: glossary instances in the Promote tab (request for v0)

Draft, 2026-12-15. **Send only after** the data-access release with `findGlossaryInstances` / `readGlossaryInstanceInputs` / `chunkEdits` is published (Linear draft: `design/linear-draft-glossary-instance-matcher.md`). Fill in the version below.

## Prerequisite

Update `@eightyfourthousand/data-access` to `<version>`. Use its `readGlossaryInstanceInputs`, `findGlossaryInstances`, the edit builder and `chunkEdits`; do not reimplement any matching rule in the app.

## Where it goes

A new step in the **Promote** tab, between writing the entries and the comments:

1. Entries (as now)
2. **Glossary instances** (new)
3. Comments (as now)
4. Mark promoted (as now)

For a batch already `promoted` (e.g. Toh 60), the Promote tab shows a **Find glossary instances** button that runs this step on its own; it does not change the batch status.

## The step

**Find.** After every entry batch is written: `readGlossaryInstanceInputs(client, work_uuid)`, then `findGlossaryInstances(...)` (default `many: 150`). Show a card: instances to add, terms affected, passages affected, in endnotes, already existing, terms skipped as `marked`, terms with no matches.

**Review.** Certain candidates (no flag, or only `endnote` / `foreign`) are accepted by default. List for the editor, grouped by term, with context (a few words either side, the match highlighted):
- candidates flagged `ambiguous` (show `alsoMatches`; the editor picks the term or drops it);
- terms flagged `common-word` or `many-hits` (show a sample of contexts; Accept all / Drop all / review one by one).

Each item: **Accept** / **Drop**. Counts update live. Nothing is written until **Write instances**.

**Write.** Build the `add-annotation` edits from the accepted candidates, `chunkEdits(edits, 50)`, and apply them with `applyWorkEdits` one chunk after another, with the same batch table as the entries (status per chunk, time, error, 90 s timeout, Stop / Resume, progress bar). A re-run is safe: find skips spans that overlap an existing instance.

**No matches.** Entries with no instances are listed; each gets a `glossary` comment “No use of this term found in the text.” with the comments step (tag `{claude, glossary, qa}`).

## Rules

Same as the rest of promotion: signed-in client only; writes to `public` only through `applyWorkEdits` (now also passage `add-annotation` edits) and `public.comments`; never update or remove an existing annotation; do not run it yourself.

## Test with

Toh 60 (promoted 2026-12-15, no instances yet): run Find, review the flagged terms, write. Then check a few passages in the Studio editor.
