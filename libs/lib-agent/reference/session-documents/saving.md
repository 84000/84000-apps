# Saving a stage's documents to storage

Every stage of the pipeline saves its deliverables to the `translation-sessions`
bucket after writing them to local files. The local files are how the translator
works; the saved copies are where the stage's record lives, and they are what a
later stage reads. A stage that only wrote locally has left its record on one
machine.

This file is the mechanism, and it is the same for every stage. Which files a
stage saves, and which of them is the primary deliverable, is in that stage's
skill and policies.

## The call

Call `write-session-documents` with:

|           |                                                                                 |
| --------- | ------------------------------------------------------------------------------- |
| `toh`     | the work's Toh number, e.g. `toh345`                                            |
| `stage`   | the stage doing the saving, e.g. `stage0`                                       |
| `files`   | one entry per file, each a `filename` and a `role` of `primary` or `supporting` |
| `model`   | your model name, and its version only if you know it — see below                |
| `summary` | what this save changed and what prompted it — see below                         |

The filename is the plain name the stage already generated, not a path. The
bucket is keyed by work and stage, so nothing is renamed at this boundary.

Do not pass `manifest.json`. The manifest recording the work, who saved the set,
when, and with what model is written for you, and is refused as an upload
precisely so its identity and timestamp are not yours to assert.

## The upload

The tool authorizes the writes and returns one `uploadUrl` per file, each valid
for two hours. **It does not carry the bytes** — PUT each file yourself, with
the `contentType` the response gives for that file:

```sh
curl -X PUT -H "Content-Type: <contentType>" --data-binary @<file> "<uploadUrl>"
```

That PUT is an outbound HTTP request the session makes itself, and it is the one
capability this step adds — the studio's other tools need nothing like it. Any
client that can read a local file's bytes and PUT them to a supplied URL is
sufficient: a shell, a code interpreter, or a plain HTTP-fetch tool all qualify,
and the `curl` above is only the most convenient form. The filesystem half is
already assumed, since a stage writes its deliverables to local files first.

If the client cannot make an outbound request, **say the documents could not be
saved to storage** rather than reporting a save that did not happen. The local
files are still the deliverables and the stage's findings still stand; what is
missing is the record the next stage reads, so a later session will find nothing
for this work and needs to be told why.

**The save is not complete until every PUT has succeeded.** The manifest is
written when the URLs are issued, so a file whose upload failed or was skipped
is described by the manifest but absent from storage. Check each response and
report any that failed.

## Repeat saves

A stage's files may be saved across more than one call — a report finished after
the main record, say. The manifest carries forward what an earlier call
recorded, so a second call does not erase the first.

Re-running a stage archives the previous revision of each path rather than
destroying it, so a re-run is recoverable. That is not on its own a reason to
re-run without telling the translator.

## On `summary`

Pass a `summary` on every save. In one or two sentences, say what changed and
what prompted it: a Stage 2 finding, a translator's request, a re-run after a
policy change. For example: "Re-drafted F.12a–15b after Stage 2 flagged the
rendering of _dharmatā_." It is at most 500 characters; a longer one is refused
and nothing is saved, so shorten it and save again.

The summary is what a translator reads in the work's save history, beside who
saved, when and with what model. Those come from the save itself, so do not
restate them in the summary. A save without a summary still succeeds, and its
history entry says no summary was recorded.

## On `model`

Record the name you know, and omit the version if you do not know it reliably.
An agent does not always know its own model version. Do not guess it, and do not
withhold the save over it.

## Session notes

After substantial work on a text, end with a session note: a short markdown
file saved under the work, not under a stage. It records what happened in the
session, and the user's verdict when they gave one, so the next session on the
text can read it.

Save it with `write-session-documents`, `stage: sessions`, as
`toh#_session_<YYYYMMDD-HHMMSS>_<xxxx>.md`: the UTC time and four random letters
or digits, chosen the first time you save a note in the conversation. Reuse
that name for every later save in the conversation; saving again replaces the
note and archives the earlier copy. Who saved it and when are recorded by the
server, so the name is only a label. Pass the session's verdicts with the save
(see below); a verdict written only in the note's text is not recorded. A save
to `sessions` returns no suggestion.

The note opens with a fixed header:

```markdown
# Session note: toh#

- Date: <YYYY-MM-DD>
- Skills: <the skill or skills used>
- Plugin: <plugin name> <version>
- Model: <your model, as for `model` above>
- Deliverables: <stage>/<filename>, one per deliverable saved this session, or none
```

Then these headings, in this order, each holding events of a line or two, or
`None.`:

- `## Done`: what was done.
- `## Corrected by the user`: what the user corrected or redirected, in their
  words where you can.
- `## Redone`: what had to be redone.
- `## Failed`: what failed or could not be done, tools included.
- `## Open`: what is left open.

State facts about the session. Give no grade or score of your own work, and no
assessment of the user: others with access to the work read this note.

After saving it, tell the user in one line that you did and where it is, for
example "Saved a session note to the work's `sessions` folder as
`toh345_session_20261215-143000_k3x9.md`."
If they ask, show it to them or correct it and save it again under the same
name.

## The verdict question

The question is one sentence: was the deliverable usable as is, usable with
changes, or not usable? It is how we learn how users judge the work, and it
must never become a nag. When in doubt, don't ask.

A save that includes a stage's primary deliverable returns a `suggestion`. Its
`askVerdict` says whether to ask, and `deliverables` names the ones the user
has no verdict or `no answer` recorded for. Never ask when `askVerdict` is
false: the user has already answered for these deliverables, in this session
or an earlier one, or the record could not be checked. When it is true, ask
only if all of these hold:

- one of these just happened: a deliverable was saved or handed over; the user
  is wrapping up after substantial work on the text; the user corrected the
  same thing twice or redid your work; the user said in their own words that
  something was wrong, slow or confusing; a tool failed and blocked them;
- the work is at a pause: never at the start of a session, never in the middle
  of a task;
- you have not asked already in this session: ask at most once a session;
- the user has not already given a verdict in their own words.

A deliverable is its stage and file name: once a user has a verdict or
`no answer` recorded for it, they are not asked about it again, in this session
or a later one, even when its content has been replaced. Another user who saves
it is asked once themselves; the suggestion tracks this for you.

Ask once for all the deliverables the suggestion names, not once per file, and
record the answer against each of them.

A session that saved no deliverable gets no suggestion. The same conditions
apply, and the question is about the session's work as a whole.

Pass verdicts as `verdicts` on the save of the note, one per deliverable:

|            |                                                                                         |
| ---------- | --------------------------------------------------------------------------------------- |
| `stage`    | the deliverable's stage                                                                 |
| `filename` | the deliverable's filename. Omit both for a verdict on the session's work as a whole    |
| `value`    | `usable as is`, `usable with changes`, `not usable` or `no answer`                      |
| `source`   | `asked` when the user answered the question, `volunteered` when they said it unprompted |
| `words`    | for `volunteered`, the user's words that carry the verdict, at most 500 characters      |

- If the user skips or declines the question, record `no answer` (`asked`) and
  don't ask again. Only a recorded `no answer` stops the question in a later
  session, so save the note before the session ends.
- If the user gives a verdict unprompted, record it as `volunteered` with their
  words, and don't ask. After a complaint, record what they said; don't follow
  it with the question.
- Don't offer to send feedback to the team. The verdict goes with the note.
