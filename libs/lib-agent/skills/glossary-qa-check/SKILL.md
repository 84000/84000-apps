---
name: glossary-qa-check
description: Check a work's glossary before publication for entries the reader will show with an empty definition. Use when an editor asks to run the glossary QA, check a work's glossary before it publishes, or find glossary entries that show no definition — "QA the glossary for Toh 204", "which glossary entries will show empty?". Downloads the work's draft and the library of other works' glossaries, finds every gap with eft, proposes a definition for each from other works' entries for the same authority fitted to this work, reports before writing, and writes only the fixes the editor approves, dry-run first. Reports stray values in the glossary settings but never changes them. Needs a shell; runs eft through its bundled launcher.
---

# Glossary QA check

A late check of one work's glossary, run once the work is otherwise ready to
publish. Finding the gaps is mechanical and eft does it. Choosing and fitting
a definition is judgement, and that is the part of this skill that is yours.
Nothing is written until the editor has seen the proposal for that entry and
approved it.

## What it finds

An entry's **definition setting** says how its own definition combines with its
authority's standard one: `overrideWithStandard`, `appendWithStandard` or
`prependWithStandard` show the standard definition (with or without the
entry's own), and `incompatibleWithStandard` shows only the entry's own.
Translators often write "use standard definition" as the entry's own text. That
is fine while the authority has a standard definition. While it has none, the
reader shows the entry with **an empty definition**.

The fix this skill writes gives the entry a definition of its own and sets its
definition setting to `incompatibleWithStandard`, so the reader shows that
definition and ignores the missing standard. Nothing else about the entry is
changed.

The check reports two kinds of finding:

- `empty-definition`: an entry the reader shows with no definition. These are
  what this skill fixes.
- `invalid-value`: a `definitionRend` or `glossMode` outside the allowed
  values. These are **report-only**: list them for the editor, who changes them
  in the studio editor. Never write them.

It does not cover hidden definitions on child name rows (they are not in the
snapshot), writing a standard definition on an authority, or duplicate
authorities.

## Read first

- `reference/proposing.md`: how to choose a candidate, fit it to this work and
  write the definition. Read it before step 4.
- `reference/import-model/glossary.md`: the `patch-glossary-entry` op, what
  `expect` guards, and comment marks in a stored definition.
- `reference/eft/running.md`: how to run eft, through this skill's
  `scripts/eft.sh`.
- `reference/local-files/layout.md`: where each file goes.
- `reference/session-documents/saving.md`: how to save the report.

Call `read-policies` for `translator-guidelines/V.H-glossaries` now. Policies
change without a release, and it sets how a definition is written.

## Needs a newer eft

The work is done by eft's `glossary check` and `glossary ops`. **They are newer
than some eft releases.** If eft answers `Unknown command` for `glossary`,
`check` or `ops`, stop and tell the editor: the glossary QA check needs a newer
eft release than this plugin pins, and it arrives with the next release of the
84000 plugins. Nothing was checked and nothing was written.

This skill needs no Supabase credentials and bundles no scripts. Never ask the
editor for a key.

## Workflow

### 1. Resolve the work and download

Resolve the work with `resolve-toh`; call its `toh` `<toh>` and its work uuid
`<work>`. Make two `download-snapshot` calls, one layer each:

- `layers: [{ "layer": "work.draft", "work": "<toh>" }]`: the work's draft.
  The check needs this layer; a bundle of separate `work.*` layers has no
  `manifest.json` where eft looks for it.
- `layers: [{ "layer": "glossary.library" }]`: every published glossary entry
  in the canon, which is where the candidate definitions come from.

Run each fetch block it returns from inside `84000/cache/bundles/`
(`reference/local-files/layout.md`). It unpacks into `snapshot-<12 hex>/`.
Reuse an unpacked `snapshot-<12 hex>/` folder that already exists only if the
`Data version` in its `README.md` is the one the call just reported, and reuse a
library copy less than a day old. The URLs are credentials: do not log or share
them.

`<tree>` below is the folder the `work.draft` call reports for the layer
(`→ snapshot-<hex>/<dir>/`), under `84000/cache/bundles/`; it holds
`manifest.json` and `raw/glossary.jsonl`. Its name is the work's first Toh,
which for a work with several may not be the one you resolved, so use the
reported one. `<library>` is `84000/cache/bundles/snapshot-<hex>/glossary-library/`. Note the draft's
`generatedAt` and `draftTouchedAt` from `<tree>/manifest.json`; the report
gives them.

If the library layer is refused or not offered, go on without it: run `check`
without `--library`. The findings still list every gap with its contexts, but
no candidates, and the report says so. The editor can give definitions
themselves or stop.

### 2. Check

```sh
sh "<this skill>/scripts/eft.sh" glossary check <tree> <run> --library <library>
```

`<run>` is a new folder, `84000/scratch/<toh>/glossary-qa/run1/` (`run2/` for
the next run). It writes `findings.jsonl` and `run.json` and prints a summary:
the entries checked and the number of each kind of finding. `run.json` records
the snapshot it read; `ops` refuses later if that snapshot's glossary changed.

An `empty-definition` finding carries the entry's `uuid`, `anchor` (`g-…`),
`english`, its `definitionRend` and `authority`; `ownDefinition` and
`ownDefinitionText` when it has text the reader hides (the translator's
placeholder); up to three `contexts` (passage label and the text around a use
of the term); and `candidates`: every definition other works show for the
authority, the most widely shown first, each with its `definition` (HTML), plain
`text` and the `tohs` that show it. `candidates` is `null` without a library
and `[]` when no other work defines the authority. An empty `tohs` on a
candidate means a work without a Toh number shows it.

An `invalid-value` finding carries the entry, the `field` and the `value`.

If there are no findings, say so, write the short report and go to step 9: its
Result says nothing was found and nothing was written.

### 3. Read how this work uses each term

The contexts in each finding are usually enough. For an entry whose contexts
are empty or too thin to tell the sense, find more by searching the English in
`<tree>/text/` (with `grep`, or `work-grep` and `work-read` on a path under
`text/`). A finding with no contexts means the
entry has no glossary instances yet; say so in the report.

### 4. Propose a definition for each gap

For every `empty-definition` finding, follow `reference/proposing.md`: choose
the candidate that fits the sense found in the contexts, fit it to this work,
keep the translator's own wording around "use standard", and write the
definition. When the entry has no candidate, there is nothing to copy: say so,
and propose nothing unless the editor asks for a definition written from the
contexts alone. Do not invent facts.

### 5. Report and ask

Write the report to `84000/deliverables/<toh>/<toh>_glossary-qa.md`, and show
it to the editor. It holds:

- the work, the draft's `generatedAt` and `draftTouchedAt`, the library's data
  version, and the run folder;
- totals: entries checked, `empty-definition` findings (with and without
  candidates), `invalid-value` findings;
- **Gaps**, one block per entry: its English and anchor, the hidden placeholder
  verbatim, one or two contexts and the sense you read, each distinct candidate
  with the Tohs that show it, **your proposed definition in full**, and what you
  changed from the source ("unchanged" if nothing);
- **Stray values**, a separate section, one line per `invalid-value` finding
  (entry, field, value), marked report-only;
- the limits above.

Say plainly that nothing has been written. The editor may approve a proposal,
edit it, choose another candidate, or skip the entry. Do not settle a choice for
them, and treat an approval as covering only the entry it was given for.

### 6. Record the decisions

Write `<run>/decisions.json`, one decision for every entry the editor has
answered, and none for an entry they have not:

```json
[
  { "uuid": "<entry uuid>", "action": "apply", "definition": "<p>…</p>", "definitionRend": "incompatibleWithStandard" },
  { "uuid": "<entry uuid>", "action": "skip" }
]
```

`definition` is exactly the text the editor approved. Give both fields on an
apply. An entry with no decision is "not reviewed" in the report.

### 7. Apply: dry run, show, write, and stale entries

A round writes the pending applies to ops files and tries them:

1. **Pending** is every `apply` decision not yet applied and not recorded as
   stale. In `<run>/round<N>/pending.json` write those decisions, as an array.
2. Turn them into ops:

   ```sh
   sh "<this skill>/scripts/eft.sh" glossary ops <run> <run>/round<N>/pending.json <run>/round<N>/ops
   ```

   It writes `ops-001.json`, `ops-002.json`, …, each `{ workUuid, ops }` with
   about 50 `patch-glossary-entry` ops. Each op sets only the definition and
   the definition setting, and its `expect` holds what the snapshot stored: the
   entry's authority and those two values, so `apply-work-edits` refuses it if
   the entry has changed or been relinked since. If an op's `expect` has no
   `authority`, this eft is older than the skill and would not catch a relink:
   stop, write nothing, and tell the editor the fixes need the newer eft release
   that arrives with the next release of the 84000 plugins. If `ops` says the
   snapshot changed since the check, stop: the files it read were replaced. Run
   the check again and review its findings.

3. **Dry run each file**: call `apply-work-edits` with the file's `workUuid`,
   its `ops` and `dryRun: true`, one file at a time. Keep the files small; a
   dry run reports every entry's names.
4. **A refusal that names an entry means it changed in the studio after the
   download.** The call is refused as a whole and writes none of its glossary
   ops. Its error names one entry, usually as
   `entry <uuid>: expected <field> to be … but found …` (an entry deleted since
   reads `<uuid> is not an entry of the work`, and one changed while the call
   was saving `… of entry <uuid> has changed`), and names only the first it
   finds. A refusal on `authority` means the entry was relinked: the definition
   approved for the old authority no longer applies. Then:
   1. record that entry as **stale**, with what the error said (the field, the
      value expected and the value found, or that it was deleted), and write
      nothing for it;
   2. remove its decision from pending (leave it in `decisions.json`);
   3. start the next round at step 2 with what remains.

   Repeat while further entries are refused. Do not retry a stale entry with
   the value now stored: the editor reviews it again in a later run. If a refusal
   names no entry by uuid (an invalid value, a permission), stop and tell the
   editor; do not loop on it.

5. **Show the editor** the dry run that passed, for every file: for each entry
   the definition and setting before and after, in full, and the list of stale
   entries so far. Ask for their go-ahead to write. A write is not a request:
   wait for a clear yes.
6. **Write**: call `apply-work-edits` again for each file, without `dryRun`,
   one file at a time. Record each entry of a file that succeeded as
   **applied**. If a file is refused now, an entry changed after the dry run:
   record it stale as in step 4, remove the applied entries as well as the stale
   one from pending, and start the next round, with a new dry run and a new
   show before anything more is written.
7. If a group comes back `applied: "unknown"`, do not send it again. Read each
   of its entries with `get-glossary-term`, `source: "draft"` and compare its
   stored `definition` and `definitionRend` with the dry run's `after` (the
   studio may sanitize the HTML, so not with what you sent): an entry where both
   match is applied, and one where they do not is still pending. A patch whose
   write landed is refused on a retry, which looks like a stale entry and is
   not. Run pending entries through a new round, with a new dry run and a new
   go-ahead from the editor.

### 8. Verify

Download the work's draft again as in step 1. If the `Data version` is the one
from before the writes, the snapshot has not caught up with the studio: wait two
minutes and download again, three tries at most. Then run `check` on the new
draft into a new run folder (`run2/`), with the same library.

Every applied entry should be gone from `empty-definition`, and should be in
the new `<tree>/raw/glossary.jsonl` with a `readerDefinition` that has text:
the check only looks at the three settings that combine with the standard
definition, so an entry whose definition became empty after the write would not
be listed. The entries the
editor skipped, the stale ones and any not reviewed should still be listed.
If an applied entry is still listed, or the snapshot never caught up, read it
with `get-glossary-term` (`source: "draft"`) and say what is stored. Do not
write again.

### 9. Finish the report and save it

Add a **Result** section to the report, and nothing in it that was not seen:

- **Applied**: every fix written, entry by entry, with the definition now
  stored;
- **Stale**: every entry refused as changed, with what was expected and what was
  found, and that nothing was written for it;
- **Skipped** by the editor, and **not reviewed**;
- the verification in step 8: what the second check listed, and, if the snapshot
  lagged, how each applied entry was confirmed.

If the editor stops before any write, the Result says so. If a report for this
work is already in `84000/deliverables/<toh>/`, say that saving replaces it
before you write. Save the report with
`write-session-documents` as `reference/session-documents/saving.md` says: `toh`
`<toh>`, stage `glossary-qa`, the file `<toh>_glossary-qa.md` with role
`primary`. The new definitions reach readers when the work
is next published.

After substantial work on the text, end with a session note, and ask the user the verdict question only as `reference/session-documents/saving.md` says.

Tell the editor what landed, what did not, and what is theirs to do: stale
entries to re-run, stray values to fix in the editor, entries with no candidate.
