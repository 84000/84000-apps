---
name: import-glossary-table
description: Import a translator's glossary table (.docx, .xlsx or .csv) into a work's glossary. Use when an editor gives you a translator's glossary file for a work — "import this glossary into Toh 335", "load the translator's terms spreadsheet", "update the glossary from this table". Maps the table's columns with the editor first, sorts every row into flagged, new, update or unchanged against the work's draft glossary, finds authorities for the new entries, reports before writing, and writes approved changes in batches, each dry-run first. Never deletes an entry. Needs a shell; runs eft through its bundled launcher.
---

# Import a glossary table

Translators deliver a work's glossary as a table in a Word file or a
spreadsheet, laid out their own way. This skill brings such a table into the
work's draft glossary: new rows become new entries, rows for existing entries
correct only what differs, and nothing in the glossary is deleted.

Read before starting:

- `reference/import-model/glossary.md`: how entries are written through
  `apply-work-edits`, and what `expect` guards.
- `reference/glossary-authorities/assigning.md`: how each new entry gets its
  authority. This skill uses it for every new row.
- `reference/local-files/layout.md`: where the files go.
- `reference/eft/running.md`: how to run eft, through this skill's
  `scripts/eft.sh`.

The table work is done by eft's `glossary` commands: `table`, `compare`,
`import-ops` and `candidates`. **They are newer than some eft releases.** If
eft answers `Unknown command: glossary` or `Unknown command: table`, the eft
this skill pins is too old: stop, tell the editor the import needs a newer eft
release, and write nothing. A few terms can still be added one by one with the
add-glossary-entries skill.

Nothing is written before the editor approves, and every write is dry-run
first.

## 1. Resolve the work and download its glossary

Resolve the work with `resolve-toh`. Call `download-snapshot` with its `work`
and unpack it into `84000/cache/work/<toh>/<generated>/`, or reuse that folder
if it already holds this snapshot. The snapshot must be `current` and in
format 3 or later (its `manifest.json` has `formatVersion` 3 and `source`
`draft`): if it is not, wait two minutes and download again, as
resolve-glossary-instances does. `<tree>` below is the unpacked
`84000/cache/work/<toh>/<generated>/<toh>/`.

Work in `84000/scratch/<toh>/glossary-import/run1/` (`run2/` for a second
run), called `<run>` below. Read the editor's file where it is.

## 2. Read the table and confirm the column mapping

```sh
sh "<this skill>/scripts/eft.sh" glossary table <file> <run>/table
```

It prints the tables (a .docx) or sheets (an .xlsx) the file holds and reads
the one with the most rows; if there are several, say which it read and ask if
that is the glossary. Give `--table <n or sheet name>` to read another, and
`--header-row <n>` when the column names are not in the first row.

It writes `<run>/table/table.json` and a proposed `<run>/table/mapping.json`,
and prints the mapping. **Before going on, show the editor the mapping**: each
column's header, the field it maps to, and a sample value. The fields are
`english` (the main translation), `alternatives`, `tibetan` (Tibetan script),
`wylie`, `sanskrit`, `attestation` (a column of attestation marks for the
Sanskrit), `other` (another language, with its `language`, such as `zh` or
`Pi-Ltn`) and `definition`. List every unmapped column (field `null`) by its
header, and say its contents will not be imported.

Continue only when the editor confirms the mapping or corrects it. Write a
correction into `mapping.json`: set a column's `field` (or `null`), and its
`language` for `other`. A table needs an English column and a Tibetan or Wylie
column.

**Attestation marks.** A Sanskrit or Wylie name can carry a mark in brackets
after it, `kleśa (AS)`, or in the attestation column. The marks read are the
attestation values (`attestedSource`), their labels (`Attested Source`) and the
codes `AS`, `AD`, `AO`, `AA`, `RP`, `RS` and `SU`. A row with any other mark
is flagged. If the table uses its own marks, such as a leading `*`, ask the
editor what each means and add it to `mapping.json` as
`"marks": { "*": "reconstructedSemantic" }`. A name without a mark is written
without an attestation, and a stored name keeps the one it has.

In a cell, Wylie, Tibetan and Sanskrit names are separated by commas,
semicolons or line breaks; alternatives and other languages by semicolons or
line breaks.

## 3. Compare the table with the glossary

```sh
sh "<this skill>/scripts/eft.sh" glossary compare <run>/table <tree> <run>/compare
```

Each row is matched to the work's entries by its Tibetan (the Wylie, and the
script read as Wylie); where several entries share the Tibetan, its English
picks one. Each row is then:

- **new**: it matches no entry;
- **update**: it matches one entry and differs from it. Only what differs is
  written: names it adds or respells, attestations it marks differently, and
  a definition whose text reads differently. A name the row leaves out is kept;
  so is a definition when the row has none;
- **unchanged**: it matches one entry and nothing differs;
- **flagged**, with the reason, and not written: no English, no Tibetan, an
  attestation mark it can't read, Tibetan and Wylie lists that can't be paired,
  a new or respelled Wylie name without Tibetan script whose script can't be
  spelled from it with certainty,
  matching several entries, an English that matches an entry whose Tibetan
  differs, another row matching the same entry or giving the same term, or an
  update of an entry the snapshot gives no authority or that was relinked while
  the snapshot was taken (download it again and compare again).

Entries of the glossary no row matches are listed as missing from the table,
under **not in the table**. They are never deleted.

It writes `comparison.json` (every row), `report.md`, `summary.json` and
`new-entries.json` (the new rows, each with its row number as its `id`).
Definitions from a table are plain text: a new or changed definition is written
as paragraphs, one per line of the cell, and markup in a stored definition is
not compared.

`apply-work-edits` needs the Tibetan script of every new or respelled Wylie
name. Where the table gives only Wylie, the script is spelled from the Wylie,
and the row is flagged if that script would not give back the same Wylie, as
plain-EWTS spellings such as `bha` (for `b+ha`) or capitalized Wylie do not;
the editor can give the Tibetan, or correct the Wylie to the house profile.

A table carries no matching mode or definition rend. A new entry gets matching
mode `match`, and the rend `incompatibleWithStandard` (it shows its own
definition) when the row has a definition, or `overrideWithStandard` (it shows
its authority's) when it has none; the report says so. An update never changes
an entry's matching mode or rend. An entry that shows its authority's definition (rend
`overrideWithStandard`) is not given the row's definition, since the reader
would hide it; the report counts these entries in one line.

## 4. Find authorities for the new rows

Follow steps 1 to 3 of `reference/glossary-authorities/assigning.md` for the
new rows: get the library, run `glossary candidates` with
`<run>/compare/new-entries.json` as the entries file and `<run>/authorities/`
as its output folder, and make one proposal per row. The ids are row numbers.
Its report groups (needs review, confident, new authority) go into this
skill's report, and its approval and writing are this skill's steps 6 and 7.

## 5. Report

Write `84000/deliverables/<toh>/<toh>_glossary-import.md` from
`<run>/compare/report.md` and the authority proposals, in this order:

1. **Flagged rows**, each with its row number, names and reasons. They are not
   written; the editor can fix the table and import it again.
2. **Counts**: new, updated and unchanged rows, and entries not in the table.
3. **New entries**, in the authority groups of `assigning.md`'s report: needs
   review, confident, new authority.
4. **Updates**, each with the entry and what changes.
5. **Not in the table**: kept, not deleted.
6. Warnings: a new or updated row's warnings stand beside it, such as a Wylie
   that does not spell its Tibetan, or a stored definition whose formatting
   the update would replace with plain text. Point each one out to the editor;
   they are written unless the editor skips the row.

Summarize it in the conversation, flagged rows and counts first. Write nothing
yet.

## 6. Approval

Write nothing before the editor approves. Record the decisions in
`<run>/decisions.json`, one per row number:

- a new row: the authority's uuid, `{ "new": { "classification": "person" } }`
  (a new authority with the headword `eft glossary candidates` proposed, and
  the classification the editor approved: `term`, `person`, `place`, `thing`
  or `text`), the same with `"headword"` and `"headwordLanguage"` for a
  headword the editor chose, or `"skip"`. To have rows share one new
  authority, add `"share": "<label>"` to the first and give the others
  `"new:<label>"`. A new row without a decision, or a new authority without a
  classification, is not written; every needs-review row needs one;
- an update: nothing to approve it with the rest, or `"skip"` to leave it out.

## 7. Write, in batches

Download the snapshot again. If its `generated` time has changed, unpack it
into its new folder and run step 3 again into `<run>/compare2/`; if the counts
or any update differ from what the editor approved, report that and ask again.
Below, `<compare>` is `<run>/compare2` when you ran it, so the ops guard the
fresh snapshot, and `<run>/compare` otherwise.

```sh
sh "<this skill>/scripts/eft.sh" glossary import-ops <compare> <run>/ops --decisions <run>/decisions.json --candidates <run>/authorities/candidates.json
```

It writes `ops-001.json`, `ops-002.json` and so on, each `{ workUuid, rows,
ops }`, sized so that each dry run's result fits in one tool result, and
`plan.json`, which lists the rows left out and the `marked` entries. Say how
many batches there are. A batch in `plan.json`'s `oversized` holds one op whose
dry run may not fit in a tool result: tell the editor which row it is, and
write it only after they have checked it in the report.

Each `patch-glossary-entry` expects the entry's authority, so
`apply-work-edits` refuses it if the entry has been relinked since the
snapshot. If one's `expect` has no `authority`, this eft is older than the
skill and would not catch a relink: stop, write nothing, and tell the editor
the import needs the newer eft release that arrives with the next release of
the 84000 plugins.

For each file, in order:

1. Call `apply-work-edits` with its `workUuid`, its `ops` and `dryRun: true`.
2. Check the result: every new row is a `create` naming the approved authority,
   every update an `update` of its entry that changes only what the report
   said, no `delete`, and `authorities` lists only approved new authorities.
3. Call it again without `dryRun`.

If a call is refused, stop and report it: a refused `expect` means the entry
changed or was relinked since the snapshot, so download it again and start from
step 3. If a group comes back `applied: "unknown"`, follow
`reference/import-model/glossary.md` before sending anything again.

## 8. Hand-off

Tell the editor what was written: entries created, linked to existing
authorities and to new ones, and entries updated. Add it to the report.

Then offer to run the resolve-glossary-instances skill on the work, to link
the imported entries where the text uses them; do not run it unasked. List
`plan.json`'s `marked` entries, by anchor and English: their matching mode is
`marked`, so resolve-glossary-instances skips them, and they need to be
linked by hand in the instances view.

Importing the same table again proposes no changes: after a fresh snapshot,
step 3 shows every written row as unchanged.
