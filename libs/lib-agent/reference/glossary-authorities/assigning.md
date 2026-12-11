# Assigning authorities to new glossary entries

Every glossary entry points at an **authority**, the term's library-wide record
that every work glossing the same thing shares. When a skill adds entries to a
work, this step picks the authority for each one, or proposes a new one, and
gets the editor's approval before anything is written. It is the slowest part
of the editors' glossary work by hand, so do it carefully rather than quickly:
a wrong link is a wrong result someone has to notice later.

It applies to **new** entries only. It never relinks an entry that already
exists, and it never changes an existing authority: not its headword,
definition, names, relations or classifications. How the entry itself is
written is in `reference/import-model/glossary.md`.

## What you start with

Each new entry as the `entry` of an `upsert-glossary-entry` op, without
`authority`, plus an `id` of your choosing (a row number, say) and, when you
have them, the passages of the work that use the term. Names need Wylie for the
Tibetan (`Bo-Ltn`): if you have only Tibetan script, convert it with
`transliterate` and add the Wylie as a name.

Same-named authorities are common and are separate things: Ānanda the Buddha's
disciple and Ānanda the nāga are two authorities. A name match is where the
work starts, not the answer. Do not pick a candidate by its classification
(term, person, place, thing or text): it describes the authority, not the
entry. A new authority, though, needs one (step 3).

## 1. Get the library

Call `download-snapshot` with `layers: [{ "layer": "glossary.library" }]` and
fetch it with the command it returns into `84000/cache/bundles/`
(`reference/local-files/layout.md`). Its `entries.tsv` holds every published
glossary entry with its authority, work and Toh numbers, and `authorities.tsv`
each authority's headword and standard definition. Reuse an unpacked copy less
than a day old. The URL is a credential: do not log or share it.

If the layer is not offered or the call is refused, look each entry up instead:
`search-entities` with `types: ["glossary"]` for each Wylie, Sanskrit and
English name,
then `get-glossary-term` with `source: "draft"` for each hit to read its
`authorityRecord`. Search with `limit: 50`: a search that returns 50 hits may
have missed an authority, so every entry it bears on is needs review. Leave
out hits from the work the entries are being added to. Group the hits by
authority, give each entry the status step 2 defines (`single` when exactly one
authority shares a Tibetan or Sanskrit name, sharing both where the entry has
both; `several` when two or more share one, or when one does and another
matches the English with no Tibetan or Sanskrit name in a language the entry
also has; `partial` when the names only partly agree or only the English
matches; `none`), and decide as below. Read
each candidate's definition with `get-glossary-term`. This is slow, so say
which way you looked.

## 2. Find the candidates

Write the entries to `84000/scratch/<toh>/glossary-authorities/entries.json`, a
JSON array of `{ "id": …, "names": [...], "definition": … }`, and run eft's
`glossary candidates` through the launcher of the skill you are in, as
`reference/eft/running.md` says:

```sh
sh "<this skill>/scripts/eft.sh" glossary candidates <library> <entries.json> <out> --work <work uuid>
```

`<library>` is the folder holding `entries.tsv` and `authorities.tsv`; `<out>`
is a new run folder, `84000/scratch/<toh>/glossary-authorities/run1/`.
`--work` leaves out the work's own published entries, so every candidate is
one other works use. Tibetan script names (`bo`) are converted to Wylie. An
authority's headword counts as one of its names. Matching ignores case (so
Wylie `kA` matches `ka`), soft hyphens, apostrophe style, tshegs and shads; in
Sanskrit, attestation notes, spaces, hyphens and `ṁ` for `ṃ`; in English,
diacritics and a leading article.

If eft answers `Unknown command: glossary`, the eft this skill pins is older
than the command: find the candidates with the lookup in step 1 instead, and
tell the editor the skill needs a newer eft release.

It writes `candidates.json`, one item per entry in input order:

- `status`: `single` (exactly one authority shares a Tibetan or Sanskrit name
  with the entry, and it shares both where the entry has both), `several` (two
  or more authorities share one, or one does and another matches the English
  and has no Tibetan or Sanskrit name in a language the entry also has, so
  nothing tells it apart), `partial` (the names only partly agree, or
  only the English matches), or `none`; the `strength` of each candidate
  below is what the rules in step 3 weigh;
- `candidates`, the strongest first, each with `authority` (uuid), `headword`,
  `standardDefinition`, `strength` (`strong` when it shares the Tibetan and,
  where the entry has one, the Sanskrit), `matched` (the names that matched),
  `works` (how many works use it) and `tohs` (bare catalogue numbers such as
  `335` or `4568-1`), the other `names` those works give it, and up to three
  of their entry `definitions` with a Toh;
- `newAuthority`, the headword a new authority would get: the first Sanskrit
  name, else the Wylie, else the English;
- `warnings`, such as `no-sanskrit` (matched on Tibetan alone) or
  `tibetan-script: …` (a Tibetan-script name could not be read with
  certainty, so it was not matched on: ask the editor for its Wylie and run
  again, or make the entry needs review).

`summary.json` counts the entries per status. The status says only which
names matched. The proposal is yours.

## 3. Propose one outcome per entry

Each entry gets exactly one proposal: an existing authority (its uuid and
headword), **needs review**, or **new authority**.

A candidate is **comparable** when there is something to compare on both
sides: the entry has a definition or passages, and the candidate has a
standard definition or entry definitions from other works.

| status    | propose                                                                                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `single`  | That authority, when it is comparable and the entry describes the same thing as the candidate's definitions. Otherwise needs review, including when either side has nothing to compare                                                                                                                                   |
| `several` | One `strong` candidate only when it is comparable, matches, and every other candidate is ruled out by its own definitions: a nāga is not a disciple, a place is not a person, one numbered set is not another. A candidate with no definitions cannot be ruled out, so the entry is needs review. Otherwise needs review |
| `partial` | Needs review: the names disagree, so the editor decides, however close the meaning                                                                                                                                                                                                                                       |
| `none`    | First search the draft (`search-entities` with `source: "draft"`, `types: ["glossary"]`) for the Wylie and Sanskrit: the library holds published works only. A hit there makes it needs review, with that authority as a candidate; else new                                                                             |

Compare meaning, not wording: a shorter or longer definition of the same thing
is compatible; one that names a different kind of being, place, text or
practice is not. The works a candidate appears in are evidence too: the same
canon section, or a work the entry's passages quote, points to it. Never
propose an authority on the English alone. When in doubt, it is needs review:
the editor decides those, while a confident proposal is easy to approve
without looking.

A **new authority** also gets a classification: `term`, `person`, `place`,
`thing` or `text`, decided from the entry's definition and the passages that
use it.

## 4. Report, grouped

Write the report to `84000/deliverables/<toh>/<toh>_glossary-authorities.md`
and summarize it in the conversation. Group the entries in this order:

1. **Needs review.** For each entry: its names and definition, then **every**
   candidate with its headword, uuid, standard definition (or, without one, an
   entry definition from another work), and the works that use it (count and
   Toh numbers), then your reasoning: what points to each and what is missing.
2. **Confident.** The entry's English and Wylie, the authority's headword and
   uuid, and one line on why.
3. **New authority.** The entry's names, the headword the new authority
   would get, and its classification. Where two new entries are the same thing, say so: they can share one new
   authority.

Give the counts per group first.

## 5. Approval

Write nothing before the editor approves. The editor may change any proposal:
accept it, pick another candidate or a different authority by uuid, make it a
new authority, or leave the entry out. Each needs-review entry needs a
decision before it can be written; an entry still undecided is not written.
Record the decisions in `<out>/decisions.json`, one per `id`: an authority
uuid, `{ "new": { "classification": "<approved classification>" } }`, or
`"skip"`. A new authority needs its classification approved with it. Decisions live in this conversation, not in a
store.

## 6. Write

Set each approved entry's `authority`:

- an existing authority: its uuid, as a string;
- a new authority:
  `{ "new": { "headword": "<newAuthority.headword>", "headwordLanguage": "<newAuthority.headwordLanguage>", "definition": null, "classification": "<classification>" } }`,
  with the headword and classification the editor approved. For two entries that share one new
  authority, give it a `uuid` in the first op and name that uuid as the second
  op's `authority`.

Call `apply-work-edits` with the `upsert-glossary-entry` ops and
`dryRun: true` first, in calls of about 50 entries. Check the result before
writing: each entry is a `create`, the authority it names is the approved one,
and the group's `authorities` lists only the new authorities the editor
approved, each with its approved `classification`. Then call again without `dryRun`. A new authority's `xmlId` is
`null` in the dry run and assigned when applied.

These ops cannot change an existing authority, and this step uses no other op
that could: no `relink`, `patch` or `delete` on an entry it did not create.
If a call comes back `applied: "unknown"`, follow
`reference/import-model/glossary.md` before resending.

Tell the editor what was written: entries created, linked to existing
authorities, and new authorities created, with their `xmlId`s.
