# Recording an editor's verdicts on Stage 2 findings

An editor who has worked through a saved Stage 2 report can say, finding by
finding, whether they agreed with it. Those verdicts are recorded in storage,
beside the findings index, so that the reviews can later be judged across works:
which categories and confidence levels the editors reject, and how often.

This file is the mechanism. When to ask for a verdict, and how to talk to the
editor about it, is in the skill.

## The call

Call `record-stage2-verdicts` with:

|                 |                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `toh`           | the work's Toh number, e.g. `toh345`                                                                           |
| `findingsIndex` | the index's filename, e.g. `toh345_stage2_findings.md`. Only when the work has more than one saved index       |
| `verdicts`      | one entry per finding: `section` and `item` as the index has them, `verdict`, and the editor's `reason` if any |

`verdict` is `accepted`, `rejected` or `modified` (the editor kept the point but
changed the wording or the fix). `reason` is at most 500 characters, in the
editor's words. Record several verdicts in one call when the editor gives
several.

The section is matched ignoring case, so "translation 14" finds `Translation`
item 14. Every section of the index can take a verdict, not only Translation.

## What is recorded

The server records, for each verdict, the finding's category and confidence as
the saved index has them, which revision of the index it refers to (a hash of
the index's text), the time and the editor's account. None of these are yours to
pass.

Verdicts are kept in `<prefix>_stage2_verdicts.json` beside the index, e.g.
`toh345_stage2_verdicts.json`. Each save adds to what earlier sessions recorded:
a verdict on a finding that already has one replaces it, and the file as it was
before is archived. Do not try to write this file with `write-session-documents`;
it is refused there.

## Refusals

A finding the current index does not have is refused, and the message names the
largest item in that section, e.g. "Translation runs to item 137". If any
verdict in a call is refused, **none** of them is saved: correct or drop the one
named and record the rest again. Tell the editor which one was refused and why;
do not guess at the item they meant.

A work with no saved findings index has nothing to record against. Say so; the
Stage 2 deliverables must be saved first.

## Reading verdicts back

Call `read-session-documents` with the `toh` and `verdicts: true` for the work's
verdicts. Each one says whether it refers to the `current` index or an
`earlier revision` of it. After a Stage 2 re-run the earlier verdicts stay
readable, but they belong to the earlier report's numbering: never read them
as verdicts on the new report's item of the same number. The result
includes a `markdown` table to show the editor.

The revision is a hash of the index's exact text, so a re-save that changes
even its formatting starts a new revision. Never re-save the index to record
verdicts.

Call `read-session-documents` with `verdicts: true` and **no** `toh` for counts
across every work that has verdicts, by category, confidence and verdict, with
the findings no one has judged counted as `no verdict`. Works whose verdicts
cannot be read are listed under `unreadable`; works with a findings index and no
verdicts at all are counted in `worksWithoutVerdicts`.
