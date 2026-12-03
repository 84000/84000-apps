---
name: add-glossary-entries
description: Add new glossary entries to a work, each linked to the right shared authority or to a new one. Use when an editor gives you terms to add to a work's glossary — "add these three terms to the Toh 335 glossary", "gloss Ānanda the nāga in this work", "create glossary entries for these names". Finds the authorities each entry could belong to, tells same-named ones apart, reports what it proposes (needs review, confident, new) and writes only after the editor approves, with a dry run first. Adds only; it never changes an existing entry or authority. Needs a shell; runs eft through its bundled launcher.
---

# Add glossary entries

This skill adds new entries to one work's glossary. The work of it is choosing
each entry's **authority**, and that step is shared with every skill that adds
entries: follow `reference/glossary-authorities/assigning.md`. How entries are
written is in `reference/import-model/glossary.md`; where files go is in
`reference/local-files/layout.md`. The candidates come from eft, run through
this skill's `scripts/eft.sh` as `reference/eft/running.md` says.

It adds only. To change an entry that already exists, or to move one to another
authority, use `apply-work-edits` directly as `reference/import-model/glossary.md`
describes; that is not this skill.

## 1. Resolve the work

Resolve the work with `resolve-toh`. Check the term is not glossed already:
`search-entities` with the work's `workUuid`, `types: ["glossary"]` and
`source: "draft"` for each English name and each Wylie name. An entry that already exists is not
added again; tell the editor and leave it.

## 2. Build the entries

For each term, build the `upsert-glossary-entry` `entry` without `authority`:

- `names`, the English first (`termType: "translationMain"`), then the Wylie
  (`Bo-Ltn`, with `contentTransformed`, the Tibetan script, from
  `transliterate`), the Sanskrit (`Sa-Ltn`) and any others, each with the
  `attestation` the editor gave; ask when it matters and you were not told;
- `definition`, as the editor gave it, in `<p>…</p>`, or none.

Give each an `id` (`1`, `2`, …). When the work's text already uses the term,
find a few passages with `work-grep` for the English: they help tell
same-named authorities apart.

## 3. Assign authorities and write

Follow `reference/glossary-authorities/assigning.md` from step 1: candidates,
one proposal per entry, the grouped report, the editor's approval, then the
dry run and the write. The report goes to
`84000/deliverables/<toh>/<toh>_glossary-authorities.md`.

Once written, the entries are in the work's draft glossary. To link their uses
in the text, the editor can run the resolve-glossary-instances skill.
