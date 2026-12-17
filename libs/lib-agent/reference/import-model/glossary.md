# Glossary entry ops

How to write a work's glossary entries through **`apply-work-edits`**. An entry
belongs to one work. It points at an **authority** (the term's library-wide
record, shared by every work that glosses it) and lists its **names**, one per
language form, the **root** (main) name first. Authorities and names rows can
be shared across works, so these ops may add them but never edit one another
entry uses in place. Changing a shared authority or name for every work that
uses it is `apply-shared-edits`, which needs `editor.admin`.

All four ops need `editor.edit`. They form the `glossary` group, which is
written after `work-metadata` and `passages`, in **one transaction**: every
entry of the call (and every new authority) is written, or none is. A call may
name an entry in at most one glossary op.

Read the entry before changing it. `get-glossary-term` with `source: "draft"`
returns the whole stored entry as `entry`: its `authorityUuid`, `definition`,
`definitionRend` and `glossMode`, and every name (the root first) with its
`language`, `content`, `contentTransformed`, `termType`, `attestation` and
`nameUuid`. It is the same object a dry run reports as `before`, so you need
no dry run to see it. `authorityRecord` beside it gives the authority's `uuid`,
`xmlId` and `headword`. The published read (the default) has none of this: the
draft tables need `editor.read`.

To build an `expect` from it, copy `definition`, `definitionRend`, `glossMode`
and `names`, and send `authorityUuid` as `authority`; leave out `uuid` and
`workUuid`.

## The four ops

- `upsert-glossary-entry` — the whole entry. Creates it when no entry has its
  `uuid`; otherwise makes the stored entry equal to it.

  ```json
  {
    "op": "upsert-glossary-entry",
    "entry": {
      "authority": "…authority uuid…",
      "definition": "<p>…</p>",
      "names": [
        { "language": "en", "content": "mind", "termType": "translationMain" },
        { "language": "Bo-Ltn", "content": "sems", "contentTransformed": "སེམས", "attestation": "attestedSource" },
        { "language": "Sa-Ltn", "content": "citta", "attestation": "attestedDictionary" }
      ]
    }
  }
  ```

  Omit `uuid` on a new entry: it is derived from the work, the authority and
  the root name's language and text, so re-sending the same op updates that
  entry (and writes nothing when nothing differs) instead of adding a second
  one. The derived uuid changes when any of those does, so an upsert without
  `uuid` that changes the authority or the root name creates **another**
  entry. To change a stored entry, give its `uuid` (or use `patch` or
  `relink`). With `uuid` given, a different `authority` relinks the entry, as
  below. An omitted `definition`, `definitionRend` or `glossMode` keeps the
  stored value. Without `expect` the op overwrites whatever is stored when the
  call is planned.

- `patch-glossary-entry` — set some fields of an existing entry, each with the
  stored value you read.

  ```json
  {
    "op": "patch-glossary-entry",
    "uuid": "…entry uuid…",
    "set": { "definition": "<p>…</p>" },
    "expect": { "definition": null }
  }
  ```

  `set` takes `definition`, `definitionRend`, `glossMode` and `names`; every
  key in `set` needs an `expect` value.

- `relink-glossary-entry` — point the entry at another authority.

  ```json
  { "op": "relink-glossary-entry", "uuid": "…", "authority": "…new…", "expect": { "authority": "…current…" } }
  ```

  A names row only this entry uses moves with it. One another entry, work or
  creator also uses is copied, and the copy moves; the others keep theirs.

- `delete-glossary-entry` — delete the entry and this work's
  `glossary-instance` annotations citing it. Its authority is removed too,
  with its names rows, when nothing else uses it (no other entry in any work,
  creator or published glossary) and it has no standard definition; the
  result's `removed` lists them. Otherwise its names rows and authority stay.
  `{ "op": "delete-glossary-entry", "uuid": "…" }`, `expect` optional.

`patch`, `relink` and `delete` refuse a uuid that is not an entry of the work.

## Names

`names` is always the entry's **whole** list after the op, root first; the
root cannot be removed. Give a name's `glossaryUuid` to say which stored row it
is. Otherwise names are matched to the stored ones: the first to the root, the
rest to a stored name with the same language and content, then to a leftover
stored name of the same language. A stored name nothing matches is removed; a
name nothing matches is added, using the authority's names row with the same
language and content when there is one (the oldest that is not `internal`)
rather than a new row. So to change the text of the entry's English name, send
the list with the new text: that row is edited, or copied first if another
work shares it, never changed under the other work.

A matched name keeps any stored `termType` or `attestation` you omit, and its
stored `contentTransformed` while its language and text are unchanged; send
`null` to clear one. A `Bo-Ltn` name whose text is new or changed needs
`contentTransformed`, the Tibetan script.

An added name reuses a row by its language and content alone. If that row's
`contentTransformed` is not the one you sent, the op is refused and names the
row: send the script as stored, or link the row with `nameUuid`. To choose the row yourself, give
`nameUuid`: an existing `names` row of the entry's authority, for instance one
of several with the same text, or when a wrong match should refuse the op
rather than add a row. Send its `language`, `content` and `contentTransformed`
exactly as stored; a link to a row with other text, or under another
authority, is refused. That holds for the row a name already
uses too, so a re-run with the same values changes nothing and one with other
text is refused, never read as an edit. With `nameUuid`, an omitted
`contentTransformed` means the row has none. To change a name's text, omit
`nameUuid`.

Fixed values, refused otherwise:

- `attestation`: `attestedSource`, `attestedDictionary`, `attestedApproximate`,
  `attestedOther`, `reconstructedPhonetic`, `reconstructedSemantic`,
  `sourceUnspecified`.
- `termType`: `translationMain`, `translationAlternative`.
- `definitionRend`: `appendWithStandard`, `prependWithStandard`,
  `overrideWithStandard`, `incompatibleWithStandard`.
- `glossMode`: `match`, `marked` (unset reads as `match`).

A stored definition can carry comment marks,
`<span class="comment-mark" type="comment" comment="…" uuid="…">…</span>`,
which anchor editors' comment threads to its text. When you patch a
definition, keep each mark unchanged around the text it covers. A dropped mark
leaves its thread unanchored.

## `expect`

`expect` holds the stored values you read: `authority`, `definition`,
`definitionRend`, `glossMode` and `names`. `names` lists every stored name in
any order, each matched on the fields you give. If any value differs from what
is stored, the whole call is refused before anything is written, and the error
names the field, the value you expected and the stored one. Read the entry
again and decide afresh; do not copy the stored value into `expect` and resend.

## New authorities

When no authority fits, create one with the entry:

```json
"authority": { "new": { "headword": "citta", "headwordLanguage": "Sa-Ltn", "definition": null, "classification": "term" } }
```

`classification` is required: `term`, `person`, `place`, `thing` or `text`.
It is written in the same transaction as the entry and gets the next free
`entity-N` `xmlId`. Its uuid, when omitted, is derived from the entry's, so a
re-run links to the authority the first run created instead of making another
(a re-run that changes its headword, definition or classification changes
nothing: the authority already exists).
To have two entries share one new authority, give it a `uuid` in one op and
name that uuid as the other op's `authority`. Search before creating: an
authority is library-wide, and a duplicate cannot be removed here.

## Result and re-runs

The `glossary` group's `changes` hold one item per op in `entries`
(`action` `create`, `update`, `delete` or `unchanged`, with `before`, `after`,
and the names rows it would copy or move), the authorities it creates, each with its
`classification`, in `authorities`, and row counts in `rows`. With `dryRun` nothing is written and a
new authority's `xmlId` is `null`; it is assigned when applied. Dry-run first
and show the editor the result.

Create entries in one call and add the `glossary-instance` annotations citing
them in the next. In one call the passages are written first, so if the
glossary group then failed, the instances would cite entries that do not
exist.

If the group comes back `applied: "unknown"`, read the entries again with
`get-glossary-term` with `source: "draft"` before sending anything. An upsert without `uuid` is safe
to resend; a patch or relink whose write landed is refused, because its
`expect` no longer matches.
