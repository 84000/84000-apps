# Glossary Builder: “Promote to production” (request for v0)

2026-12-11, updated 2026-12-14. Repo: `84000/studio-glossary-builder` (main `68bae81`). Plan: `design/glossary-promotion-plan.md`.

## Prerequisites (do these first)

1. **Add `@eightyfourthousand/data-access@2026.12.10`** (published 2026-12-14). It includes DEV-979: `upsert-glossary-entry` requires `classification` on a new authority (`term`, `person`, `place`, `thing`, `text`) and the save writes the `authority_classifications` row. Import `applyWorkEdits` (and its types) from the package root.
2. **Upgrade Next.js 15.5.9 → 16.** The package declares peer dependencies `next ^16.0.0`, `react ^19.0.0`, `react-dom ^19.0.0`; a plain install fails on the Next 15 peer conflict. Upgrade `next` (and `eslint-config-next` if present) to 16 and fix anything the upgrade breaks. Do not install with `--legacy-peer-deps` or `--force`.
3. Check the app still builds and the existing tabs work after the upgrade, before adding the button.

The DEV-979 database migration (`infra` #92) must be live in production; Jeff confirms before the button is used.

## What it does

From a batch whose status is `ready`, write the batch's glossary into production in one save, using the studio's own write path: `applyWorkEdits` from `@eightyfourthousand/data-access`, with one `upsert-glossary-entry` op per entry. Then add comments and record the promotion in staging.

This is the first write to `public.*` from the app. The rule “never write to `public`” is relaxed for this action only: through `applyWorkEdits` (entries) and `public.comments` (inserts). Everything else stays read-only. Use the signed-in user's Supabase client (never a service-role key).

## Button

- **Promote to production**, in the batch header, next to **Reopen**.
- Enabled only when: batch `status = 'ready'`; `staging.glossary_promotion_blockers` returns 0 rows for the batch; the signed-in user can edit (the save is refused otherwise; show “Your account cannot promote glossaries”).
- Hidden for `promoted` batches; they show a “Promoted on … by …” badge instead.

## Flow

1. **Reload** the batch, its non-rejected entries and their names, and re-check `ready` and 0 blockers.
2. **Build the ops** (below).
3. **Dry run:** `applyWorkEdits({ client, workUuid: batch.work_uuid, ops, dryRun: true })`. Show a summary dialog:
   - entries to create (and any `update` / `unchanged`: there should be none for a new glossary; list them if present);
   - new authorities (`groups[0].changes.authorities`), with counts by `classification`;
   - names inserted / reused, `glossaries` rows and edges (from `groups[0].changes.rows`);
   - any warnings, and the error if the dry run fails (nothing is written; show it and stop).
4. **Confirm** (“Write 866 entries to production”).
5. **Apply:** the same call without `dryRun`. One transaction for all entries: either all are written or none.
   - On failure: show the error; nothing in staging changes. If the error says the save may have been applied, tell the user to reload and check before retrying.
6. **Comments** (below), then **staging write-back** (below).
7. Toast, reload; the batch now shows as promoted, read-only.

## Building the ops

One op per entry with `authority_status` in (`matched`, `accepted`, `approved_new`):

```ts
{
  op: 'upsert-glossary-entry',
  entry: {
    uuid: rootName.uuid,                       // the entry's translationMain staged name
    authority: entry.authority_status === 'approved_new'
      ? { new: {
          uuid: newAuthorityUuid(entry),       // generate once (crypto.randomUUID) and keep for the write-back
          headword: entry.new_authority.headword,
          headwordLanguage: entry.new_authority.headword_language,
          classification: entry.table_type,    // 'term' | 'person' | 'place' | 'text'
        } }
      : entry.authority_uuid,
    names: [rootName, ...otherNames].map((n) => ({  // root first, then by language and position
      glossaryUuid: n.uuid,
      language: n.language,
      content: n.content,
      ...(n.language === 'Bo-Ltn' && n.content_transformed ? { contentTransformed: n.content_transformed } : {}),
      ...(n.language === 'en' ? { termType: n.term_type } : {}),
      attestation: n.attestation,
    })),
    definition: definitionFor(entry),          // entry.definition_final, or the mention form below; null when none
    definitionRend: entry.definition_rend,
    glossMode: 'match',
  },
}
```

- Check the field names against the package's published types (`lib/work-edits/types.d.ts`); the types win over this sketch.
- Keep the staged uuids: they become the `glossaries` row uuids, so staging stays linked to production.
- Do **not** send xmlIds, labels or `verified` (not written; DEV-979 non-goals).

### Cross-reference definitions (“See …”)

An entry whose definition is `See “X.”` links to the entry X of the same batch as a **glossary mention**. Match X (soft hyphens and final punctuation removed, case-insensitive) against the batch's English names; `entity` = that entry's root uuid. Write:

```html
<p class="definition">See <span data-items="[{&quot;uuid&quot;:&quot;{new uuid}&quot;,&quot;entity&quot;:&quot;{target root uuid}&quot;,&quot;linkType&quot;:&quot;glossary&quot;,&quot;isSameWork&quot;:true,&quot;displayText&quot;:&quot;{X}&quot;}]" class="mention-container" data-type="mention"><a class="mention-link" type="mention" uuid="{new uuid}" entity="{target root uuid}" entity-type="glossary" href="#" data-same-work="true">{X}</a></span>.</p>
```

This is the shape the studio editor's mention node stores (`MentionSSR.renderHTML`). If X matches no entry, keep the text as it is and add a warning to the summary. Toh 60 has 6, all matched.

## Comments (after a successful apply)

Insert into `public.comments`, one row per source, all with:
- `entity_type = 'glossary'`, `entity_uuid` = the entry's root uuid, `parent_uuid = null`;
- `user_uuid` = the signed-in user;
- `content` as HTML paragraphs (`<p>…</p>`, text escaped);
- `tags` = `{claude, glossary}` plus the extra tag noted.

| Source (staging) | Content | Extra tag |
|---|---|---|
| `editor_note` | `Editor note: …` | — |
| each `word_comments` item | `Word comment by {author}: {text}` | `word-comment` |
| each `reference_tags` item | `target: "toh3682"` / `text: "Reference Toh 3682 F.111.a"`, plus “This text is published. Activate the link from the editor with a mention.” when the target work is published (`publicationStatus` `1` or `1.a`) | `pending` when not published |
| `definition_source = 'copied'` | `Definition copied from Toh N, <i>Title</i>.` (from `definition_copied_from` → its work) | — |
| issues with `severity = 'warning'` and rule E-CORRECTED, E-NAMEREMOVED, G-TIBHITS, G-PROPOSE-STD or G-DEFSAME | `{rule}: {message}` | — |

Make it safe to retry: before inserting, skip a comment whose `entity_uuid` and `content` already exist. If inserting comments fails, show “Entries written; comments not yet added” with a **Retry comments** button (the entries are not re-sent).

## Staging write-back (last)

- `glossary_entries.authority_uuid` = the uuid sent in `authority.new.uuid` for each `approved_new` entry.
- `glossary_names.name_uuid` for names that had none: from the applied result, `groups[0].changes.entries[].after.names[]`, which carries `glossaryUuid` and `nameUuid` (confirmed in the 2026.12.10 types); match on `glossaryUuid`.
- `glossary_batches`: `status = 'promoted'`, `promoted_at = now()`, `promoted_by` = the user.

## After promotion

- A promoted batch is **read-only** in every tab (no decision controls, no add/remove names, no Reopen).
- Batch list: status badge `promoted`.

## Not in scope

Glossary-instance annotations in the passages; creating `published_glossaries`; deleting the staging batch; rollback (by hand, see the plan).

## Test with

Toh 60 (Celso approved all authorities, 2026-12-11): expect 866 entries, 516 new authorities (each with one classification), 1,167 new names, 1,013 reused, 2,180 rows and 2,180 edges, 6 cross-reference mentions, comments from 11 editor notes, 6 entries with Word comments, 8 with reference tags and 13 copied definitions. Run the dry run first and compare these counts before applying.
