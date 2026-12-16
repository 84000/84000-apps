# Reading documents an earlier stage saved

A stage that depends on an earlier one reads that stage's record out of the
`translation-sessions` bucket, not off local disk. The earlier stage may have
run weeks ago, in another session, on another machine, or for someone else, so a
local file is not evidence of anything and its absence is not evidence either.

This file is the mechanism. Which document a stage depends on, and what to do
when it is not there, is in that stage's skill and policies.

## The call

Call `read-session-documents` with:

|                |                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `toh`          | the work's Toh number, e.g. `toh345`                                                                                |
| `stage`        | the stage whose documents you want. Omit it to cover every stage of the work                                        |
| `names`        | the filenames to read, e.g. `["toh345_stage0.md"]`. Requires `stage`. Omit to list what is saved without reading it |
| `history`      | `true` for the work's save history instead of its documents — see below                                             |
| `archivePaths` | earlier versions to read, by the archive path a history entry gives. Needs no `stage`                               |

Markdown and JSON come back inline as text. A `.docx` comes back as a signed
download URL for you to fetch — an editor's Word document is of no use to a
model as bytes, so nothing tries to inline it.

Calling with just the `toh` lists everything saved for the work, across stages.
That is how to discover what an earlier stage actually produced, rather than
assuming it produced the minimum: a collation report, a supplementary record.
Each stage's `manifest.json` is readable the same way and says who saved that
stage's files, when, and with what model.

## The save history

Call `read-session-documents` with the `toh` and `history: true` for a dated
history of every save to the work, newest first; add `stage` to limit it to one
stage. Each entry gives when the save was made, who made it, with what model,
the summary the saving agent gave, and the files it saved with their roles. A
file whose save replaced an earlier version carries `previousVersionPath`, the
archive path of that earlier version: pass it in `archivePaths` (with the `toh`)
to read it, inline for markdown and JSON or as a download URL for a `.docx`. The
result also has the history as `markdown`, ready to show a translator.

An entry is recorded when the save was authorized, before the files are
uploaded, so it does not on its own confirm that every upload finished. A
history that cannot be read comes back as an error, never as an empty one.

## Session notes

Session notes about the work live in its `sessions` folder, beside the stages.
A call that names no stage leaves them out. Call with the `toh` and
`stage: sessions` to list them: each note comes with who saved it and when, and
the result also lists every verdict users gave, with its deliverable, value,
source, user and time. Read a note by name, with `stage: sessions`, to see what
an earlier session did, what the user corrected and what it left open.
`history: true` is refused for `sessions`; the listing already says who saved
each note and when. A save is recorded when it is authorized, before the
upload, so a listed save does not on its own prove the note's upload finished.

## Absent is not unreadable

The two come back as different errors, and the difference decides what to do:

- **No document matched** — nothing has been saved under that name. The stage
  you depend on has not run, or did not save. Follow your own skill and
  policies: usually stop and say which stage is missing.
- **Could not read** — the document may well exist and storage failed to hand it
  over. Stop and report that. It is a transient condition, not a missing record.

**Never treat a failed read as an absent document.** A stage told its
predecessor produced nothing will start over and re-derive work that is sitting
in storage — which loses the earlier stage's judgment calls, and silently.
