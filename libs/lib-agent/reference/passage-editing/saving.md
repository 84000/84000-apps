# Saving a changed passage

Use **`apply-work-edits`** with the edit ops below, sent as
`{ "workUuid": "…", "ops": [ … ] }`. You send what you want changed and it works
out the consequences: the offsets of every other annotation on those passages,
the annotations you did not mention, the content, the sort of a passage you
insert.

The same tool's `upsert-passage` op is for filling a work that has no passages
yet (see `reference/import-model/operations.md`). It takes a passage's whole end
state, which on a populated work means reconstructing everything you are not
changing — see _Why not the import op_ below. The two cannot be mixed in one
call.

The older `apply-passage-edits` tool takes these same edits as `edits`. It is
kept only for plugins that have not updated; do not use it.

## The edits

| op                  | what it does                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `delete-text`       | cuts `start`–`end` out of the passage content; `text` must be exactly what that range holds |
| `add-annotation`    | adds an annotation of `kind` at `start` (and `end`, if it spans)                            |
| `remove-annotation` | removes the annotation with that uuid                                                       |
| `insert-passage`    | inserts a passage before an existing one                                                    |

`delete-text` refuses the whole call when its `text` is not what the stored
passage holds at `start`–`end`. Copy it from the passage you read.

`add-annotation` without `end` makes a zero-length marker, which is what a folio
mention or an end-note link is. See `reference/import-model/annotations.md` for
the kinds and the `data` each one needs; a kind with no importer is refused
outright rather than silently dropped.

`add-annotation`'s `toh` is the list of toh views the annotation shows in, such
as `["toh772"]` in a work catalogued as toh772 and toh907. Each value must be one
of the work's tohs as stored (`toh772`, not `Toh 772`), or the whole call is
refused. Omit it for an annotation that shows in every view. It is not
`data.linkToh`, which is a folio's own toh, the catalogue entry the folio belongs
to; a `toh` inside `data` is not read.

## Offsets are read in the stored coordinates

**Every offset you send is a position in the passage as it is stored now**,
before any edit in your list is applied. You do not adjust for your own edits.

Cut a nine-character marker at 14 and add a mention at 14, and the mention lands
where the marker was; a glossary instance at 30 moves to 21 without you saying
so. Several edits on one passage are fine and order does not matter.

What the tool does with the annotations you did not name:

- one **before** the cut stays where it is;
- one **after** it moves back by what was removed;
- one that **spans** the cut keeps its start and loses the cut from its end;
- one whose text was **entirely** deleted is dropped, with a warning naming it —
  keeping it would turn a range into a zero-length marker, which means something
  else. If that surprises you, your edit was wrong;
- one whose range was **already** outside the passage is left as stored, with a
  warning: there is no right place to move it to.

An `add-annotation` identical to one already there — same kind, same position,
same data — is skipped with a warning, so sending the same add twice is safe. The
annotation's uuid is derived from its passage, kind, position and data, so the
same add sent twice, even by two calls at once, is written as one row — unless
an identical annotation from an earlier add has since been moved, on this
passage or to another, when the new one gets a uuid of its own and the moved
one stays where it is.

Read `offsets.md` for why this is the part worth getting right.

## Preview with `dryRun`

`dryRun: true` computes the result and returns it without writing. That is the
preview: the `passages` group's `changes` hold each passage's content as it
would stand and its annotation count, and its `warnings` say what moved or was
dropped.
Show the editor that, not a description of your intentions. See `preview.md`.

## What a write guarantees

A write of edit ops is **all or nothing**: the content, every annotation and
any label the insert renumbers land together, or none of them do. Every edit is
checked against the stored passages first, and one that does not match — a
`text` that is not there, a passage or annotation that is not in the work —
refuses the whole call before anything is written.

The result lists each group it planned or wrote under `groups`, and `success`
says whether all of them went through. Check `success` and `error` first: a call
refused outright (an unknown op, or `upsert-passage` mixed with edit ops) wrote
nothing and may have no `passages` group to read. Otherwise the `passages` group's `applied` says what
happened to it:

- **`true`** — written.
- **`"unknown"`** — the write may have landed, but its answer was lost. **Re-read
  the passages with `get-passage` and compare them with what you sent before you
  issue anything again.** Send only what is missing.
- **`false`** — nothing was written. `error` says why; fix what it names and
  send the call again.

With `dryRun`, every group says `applied: false`: nothing was written.

Each changed passage in the `passages` group also lists the annotations the call
`added` and `removed`, each with its `passage`, `start`, `end`, `kind`, `toh` and
`data` (the annotation's fields as stored, named as `add-annotation`'s `data`
names them); a removed one carries its
`uuid`. Both lists use the same shape, so a marker removed from one passage and
re-added to another can be compared field by field before anything is written.
`removed` also holds annotations whose text a `delete-text` cut, which a warning
names. A stored field `add-annotation` cannot set, such as a mention's link
status, shows in the removed entry and not the added one, so the comparison
catches it.

If the same call also changes the work's metadata (`update-work` and the
other metadata ops), that group is written first. When it fails, the passages
are listed in `notAttempted` and nothing of them was written. Glossary entry
ops (`reference/import-model/glossary.md`) are written after the passages.

The tool never retries for you. After `"unknown"`, do not resend the same call
blindly:

- a repeated `delete-text` is usually refused, because its `text` is gone — but
  not always: cutting one "x" out of "xx" leaves an "x" at the same offsets;
- a repeated `insert-passage` inserts a second passage. Inserts are never
  treated as duplicates, because two identical neighbours can be deliberate.

## Inserting a passage

`insert-passage` takes the passage it goes **before** and adopts that passage's
sort; the save path shifts the run beginning there to open the slot. Do not hunt
for an unused number — sorts need not be contiguous and passages may share one.

`label` defaults to none and `type` to the anchor's type.

An inserted passage gets its uuid only when it is written, so to fill it in the
same call give the insert a `key` of your choosing (not a uuid, unique in the
call) and name that key as an `add-annotation`'s `passageUuid`. Only
`add-annotation` can name a key. The dry run names the passage by its key and
says which passage it goes `before`, with its `label` as sent. The insert and
every other passage edit op in the call land together or not at all.

Moving the offset-0 folio markers of 1.1 into a new unlabelled passage before
it, in a work catalogued as toh772 and toh907:

```json
[
  { "op": "insert-passage", "key": "head", "before": "<1.1 uuid>", "content": "" },
  {
    "op": "add-annotation",
    "passageUuid": "head",
    "kind": "mention",
    "start": 0,
    "data": {
      "entity": "<folio uuid>",
      "linkType": "folio",
      "linkToh": "toh772",
      "isSameWork": true
    },
    "toh": ["toh772"]
  },
  { "op": "remove-annotation", "passageUuid": "<1.1 uuid>", "annotationUuid": "<marker uuid>" }
]
```

with one `add-annotation` and one `remove-annotation` per marker. A plain folio
marker takes its label from its folio, so it has no `text` unless one was set by
hand. Take each
marker's `data` and `toh` from the `removed` listing of a dry run that removes
them, and check that the `added` listing matches it before writing. The re-added
markers get new uuids.

## Why not the import op

`upsert-passage` replaces a passage's stored annotations with the set you
send, so on a populated work you would have to re-send every annotation you were
not changing, at offsets you had re-mapped yourself, along with the passage's
existing `uuid`, `sort`, `label` and `type`. Anything you omitted would be
deleted or overwritten.

That is what the edit ops exist to do for you. Reach for `upsert-passage` only to fill a work that has no passages, or to re-run an import that
failed partway.

## Re-running an import

A large import is saved in chunks, so it is not all or nothing: a failure
partway leaves the earlier chunks written, and the `passages` group comes back
`applied: "unknown"`.

**Send the same ops again.** A passage sent without a `uuid` gets one
derived from the work and its position (its `docx-<sort>` xmlId), and an
annotation sent without one gets one derived from its passage, kind, range and
data. A re-run therefore updates the rows the failed run saved instead of adding
them a second time, and ends with the rows one clean run would have written.

If the ops changed between runs, the re-run still matches by position. A
shorter run leaves the passages past its end in place, and the result warns
about them by xmlId. If an edit has moved a passage the earlier run saved out
of order among this import's passages, the re-run is refused and nothing is
written. A passage pushed down by an insert, or by the earlier run's own
placement, still matches. One case is refused though nothing moved: when
passages share a sort and a retry fails after making room for one but before
committing, the room it made stays and later runs read it as a move. Send the
stored uuids to re-run past it. The check compares the import's passages with
each other, so it misses a move when only one of them is stored, or a move past
passages this import does not send: to rewrite one passage, send its stored
uuid. An annotation an edit moved to another passage is never taken from it:
the re-run saves its own copy under a new uuid and warns.

A uuid the tool derives never repeats one you sent, so passages and annotations
with and without uuids can be mixed. A work imported before uuids were derived
cannot be matched, so a re-run over it is refused rather than adding its
passages a second time; send the stored uuids to rewrite those passages.

## A sort is a reading position, not a passage

Two passages in one work may share a `sort`, and when they do they differ by
`toh`. A single work can be catalogued under several Tohoku numbers, and those
versions are usually near-identical — a handful of passages carry the variation
and the rest are common to all of them.

So the tuple that identifies a passage is **`(work, sort, toh)`**, not
`(work, sort)`. Match the passages you read on all three. Keying on `sort` alone
silently conflates a passage with its variant under another Tohoku number, and
writing back then overwrites one with the other.

`toh` is set only where it has to be:

- **`toh` unset** — the passage belongs to every Tohoku number the work carries.
  This is nearly all of them.
- **`toh` set** — the passage is the variant for that number, and its siblings at
  the same `sort` cover the others.

Leave that scoping exactly as you found it. A `toh` you drop turns a variant into
the shared text for every version of the work; one you invent splits a shared
passage away from the versions that still need it.

Inserting at a shared sort displaces **every** variant there, because the shift
keys on the work and the sort alone. That is right — they are one reading
position — but it means an insert is a change to the whole work, not to one
Tohoku number. If you meant to add something for a single version, say so in the
preview: what you are actually doing is adding a position to all of them.

## Legacy annotations are preserved, not lost

Some passages carry `deprecated-*` annotations — around 23,000 rows across the
library, left by earlier migrations. They have no domain model, so a read cannot
say what they are beyond "unmodelled".

They are kept verbatim through an edit, moved exactly with your cuts like any
other annotation, and written back as they were. You do not need to do anything
about them, and you do not need to avoid a passage that has one. If you
deliberately want one gone, remove it by uuid like any other annotation.

One of them is worth knowing about: `deprecated-temp-mention` holds content in
exactly the shape of a folio mention. Those are not folio mentions and a reader
does not render them as such.
