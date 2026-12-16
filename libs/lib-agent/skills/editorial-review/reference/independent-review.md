# The independent review of an editorial review report

Before an editorial review report is saved, a reviewer with a fresh context checks its
findings against the sources and reports to you, the author, as a code reviewer
reports on a change. You check each objection against the source yourself and
correct the report where the reviewer is right. The editor receives the
corrected report in its usual format, and a saved record of what the review
found and what you did about it.

This file is the mechanism. Where it sits in the working order is in the skill.

## When it runs

On every editorial review run, without the editor asking for it: after the three
deliverables are written to local files and have passed the workflow's
verification pass, and before anything is saved to storage or given to the
editor. Only the reviewed version is saved. Never save an unreviewed copy of the
report, the `.docx` or the findings index first, even to keep it safe.

The review never blocks a run. If it cannot be completed, the report is saved as
written and the record says why (_When the review fails_, below).

## How it runs

- **A separate agent.** If you have a tool that launches a separate agent, use
  it to launch the `editorial-report-reviewer` agent this plugin ships (it may be listed
  as `84000-translator-tools:editorial-report-reviewer`). The record calls this a
  `separate agent` review.
- **A same-session pass.** Otherwise, run the same checks yourself as a
  separate pass (_The same-session pass_, below). The record calls this a
  `same-session pass`.

Decide which before launching: look at the agents your launch tool offers. If
`editorial-report-reviewer` is not among them, or a launch is refused because no such
agent exists, the client cannot run this review as a separate agent: run the
same-session pass. Any other launch error is a failed launch (_When the review
fails_, below).

Do not ask the editor which to use.

## Launching the reviewer

The launch message names the work, the files and the round, and nothing else:

- the work's Toh and title;
- the absolute paths of the report (`toh#_stage2.md`) and the findings index
  (`toh#_stage2_findings.md`), whole, as you wrote them;
- the draft the report reviews: where the editor supplied a file, the absolute
  path of the text you reviewed from (a markdown or plain-text copy where the
  file is a `.docx`), and that the saved draft translation is not to be read;
  otherwise, that it is the saved draft translation, to read with
  `read-session-documents`;
- the round: one or two;
- in round two, a list of the findings you corrected or added since round one,
  by Section and Item as the index now numbers them.

It contains no summary of the findings, no argument for them and no hint about
which to look at. The reviewer's definition says what to check; your account of
the findings is what it is there to check independently of.

## Rounds

There are at most two review rounds per run.

1. **Round one** covers the findings the reviewer's definition names: at least
   every _Translation_ finding with `high` confidence and every finding that
   cites a reading from a witness other than the Degé.
2. **Round two** runs only if you changed the report after round one, and it
   covers only the findings you corrected or added. A withdrawal alone does not
   call for one.

A relaunch after a failed launch is not a new round. There is no third review.
After round two you may still correct or withdraw a finding the reviewer
disputes, on the same terms as below; the record lists those changes as not
re-checked.

**Coverage.** Check each reply against the findings its round must cover:
round one's required set, or the findings named for round two. A required
finding the reply has no row for is recorded as `not checkable`, with
the reason `not reached by the reviewer`, so a partial review never reads as a
complete one.

## What you do with the review

For each `disputed` finding and each other observation, check the objection
against the source itself before changing anything: the folio, the witness or
the draft passage the reviewer names. The reviewer can be wrong, and a wrong
objection must not remove a right finding. Then do one of:

- **correct** the finding, or for an observation you verify, add a finding or
  correct one;
- **withdraw** the finding;
- **keep** the report as written, with a one-line reason.

A `not checkable` status is no reason to change a finding: leave it as it is.

After any change, bring all three local files back into agreement: re-sort and
renumber the section, update the global issues and any **Also at** that cite a renumbered or
withdrawn entry, regenerate the `.docx` from the corrected report, and run the
workflow's verification pass again.

**The report carries no trace of the review.** A corrected finding reads as an
ordinary finding, a withdrawn one is gone, and a finding kept over the
reviewer's objection is not marked. The report, the `.docx` and the findings
index keep their format: no new marks, rows, columns or lines. What the review
did is in the record alone.

## The same-session pass

Where no separate agent can be launched, run one round yourself, after the
report is written and before it is saved:

1. Re-read the report and the findings index as files, whole, rather than from
   memory of writing them.
2. Take the same findings the reviewer would: every _Translation_ finding with
   `high` confidence and every finding citing a witness other than the Degé.
3. For each, check that the Tibetan it quotes is what the source has at the
   folio it cites, that a witness reading is in that witness, that the English
   it quotes is what the draft translation says there, and that its claim follows.
4. Give each a status, `confirmed`, `disputed` or `not checkable`, by the same
   rules: dispute only an error that is plain from the sources; a poor witness
   eText or no shell makes a witness reading `not checkable`, never `disputed`.
5. Respond to each `disputed` finding as above, and write the same record,
   marked `same-session pass`, with its Round column `1`.

A same-session pass has one round only: nothing is reviewed a second time.

## When the review fails

If the reviewer cannot be launched, fails, or returns nothing usable in round
one (no rows, or no row that names a finding in the index), save the report as
written. The record says `not completed` and why, in one line, and has no rows.
The delivery message says the same. Rows that name no finding in the index are
left out of the record, and the findings they may have meant count as not
reached.

If round two fails the same way, round one stands: the record says
`separate agent`, one round, and in its Rounds row that round two was not
completed and why; your changes after round one are listed as not re-checked.

You may relaunch once after a failed launch. Do not switch to a same-session
pass after a launch has failed: the record says what happened.

## The record

Save the record with the three deliverables, in the same
`write-session-documents` call, under `stage2`, as a `supporting` file named
`toh#_stage2_check.md` (`toh#_stage2_<range>_check.md` for a report on a folio
range, where the report's own filenames carry that range). You save it, not the
reviewer. Write it to `84000/deliverables/<toh>/` beside the deliverables.

It opens with a table:

|                    |                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| How the review ran | `separate agent`, `same-session pass`, or `not completed` and the one-line reason                                                          |
| Rounds             | how many rounds ran                                                                                                                        |
| Findings checked   | for each section, how many findings were checked out of how many it has, with any not reached, e.g. `Translation 20 of 52 (3 not reached)` |
| Statuses           | the count of each status: `confirmed`, `disputed`, `not checkable`                                                                         |
| Responses          | the count of each response: `corrected`, `withdrawn`, `kept`                                                                               |
| Observations       | how many, and the count of each response: `added`, `corrected`, `declined`                                                                 |
| Wider problems     | the reviewer's warning (more than 10 other observations in a round), in its words; or `none`                                               |

Then the checked findings, one row per checked finding: round one's rows in that
round's order, then round two's:

| Section | Item as reviewed | Item in saved report | Round | Status | Reason and evidence | Response |
| ------- | ---------------- | -------------------- | ----- | ------ | ------------------- | -------- |

- **Section** and **Item as reviewed** are as the index the reviewer was given
  numbered the finding in that round.
- **Item in saved report** is the finding's number in the saved findings index,
  or `withdrawn`. Withdrawing, adding or re-sorting a finding renumbers the
  items after it, so the two numbers can differ. The saved one must match the
  saved findings index, so that a row can be matched to the finding it
  describes in the saved report.
- **Reason and evidence** are the reviewer's, for `disputed` and
  `not checkable` rows.
- **Response** is `corrected`, `withdrawn`, `kept` and its one-line reason, or
  empty where none was needed.

A finding checked in both rounds has a row for each.

Then the other observations, each with its round, the passage, the reviewer's
statement and evidence, and your response: `added` (with the Section and Item
of the new finding as the saved findings index numbers it), `corrected` (with the finding corrected), or `declined`
and its one-line reason. Write "None" when there were none.

Last, the findings changed after the last review, each by Section and Item in
the saved report, with what changed, listed as not re-checked. Write "None"
when there were none.

## What the editor is told

The message that delivers the report says:

- whether a review ran and how (`separate agent`, `same-session pass`, or
  `not completed` and why), and how many rounds;
- the counts: findings checked out of how many, any not reached, each status
  and each response;
- by Section and Item in the saved report, any finding kept although the review
  disputed it;
- the reviewer's warning of wider problems, if it gave one;
- that the record is saved, by its filename.
