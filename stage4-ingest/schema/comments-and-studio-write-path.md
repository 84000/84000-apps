# Review comments and the Studio write path

## Review comments (`comments` + `comment` annotations)

These are used to hand the digital editor items to check. Observed 2026-11-13; entity types and glossary comments confirmed in production 2026-12-10.

**`public.comments`**

| column | type | notes |
|---|---|---|
| `uuid` | uuid PK | default `gen_random_uuid()` |
| `parent_uuid` | uuid | null for a thread root; replies point to their parent |
| `entity_uuid` | uuid NOT NULL | the commented entity: a passage uuid, a bibliography uuid, or (glossary) the `translationMain` `glossaries.uuid` |
| `entity_type` | text NOT NULL | **singular**: `passage` (3,024 rows on 2026-12-10), `bibliography` (6), `glossary` (first written 2026-12-10 by the editor). No check constraint on the value |
| `content` | text NOT NULL | HTML, e.g. `<p>…</p>` |
| `user_uuid` | uuid NOT NULL | author account (FK to `auth.users`). Claude's comments: **Claude Digital Editor Agent**, `97a09bad-0203-48a9-ac78-f82baa79caf9` (decided 2026-11-16, see `design/two-skill-design.md`). Local sandbox testing (Celso, 2026-11-25): **Test Reader**, `66666666-6666-6666-6666-666666666666`, since the Claude account does not exist locally. Word comments: the author's own account when found (`user_profiles.full_name`, then `username`; exactly one match), otherwise the Claude account naming the author (Celso, 2026-12-02) |
| `created_at`, `updated_at` | timestamptz | default `now()` |
| `resolved_at`, `resolved_by` | | null until resolved |
| `tags` | text[] NOT NULL | default `{}`. Existing example: `{pending}`. Ingest tags: `claude` + `critical` / `corrected` / `context` / `glossary` / `qa`, `word-comment`, and `pending` for unpublished reference links and 84000 hyperlinks (I-LINK) |

**Check constraints** (2026-12-10): `comments_replies_not_resolved` (a reply, `parent_uuid` not null, cannot be resolved) and `comments_resolved_pair` (`resolved_at` and `resolved_by` are both null or both set). Nothing on `entity_type`.

**Passage anchor:** a `passage_annotations` row with `type = 'comment'`, `start`/`end` spanning the text, and `content = [{"uuid": <comments.uuid>}]`. The comment row carries no offsets. Comments are draft-only: no published copy, so the publish snapshot excludes `comment` annotations.

### Glossary comments (confirmed 2026-12-10)

Observed from a comment Jeff made in the Studio editor (`b63c17c2-…`, on `UT22084-096-021-260`):

- `entity_type = 'glossary'`;
- `entity_uuid` = the **`translationMain` row** of the entry in `public.glossaries` (one comment covers the whole entry);
- **no `passage_annotations` anchor**;
- root comment, `tags = {}`, HTML content; an `@name` typed in the editor is stored as plain text.

Glossary promotion uses this shape: each staged entry's notes (editor note, Word comments, warning issues, copied-definition provenance, `<Reference Toh …>` tags) become `glossary` comments on the promoted `translationMain` row, whose uuid is the staged name's uuid. Tags `{claude, glossary}`, plus `pending` for unpublished reference links. Word comments on glossary rows are written only here, never by the passage ingest (Celso, 2026-12-02).

### Pending-link comments from `<Reference Toh …>` (decided 2026-11-17)

Created at ingest for every well-formed `<Reference Toh N [note]>` tag (rule I-REFLINK), after which the tag is deleted.

- **Anchor:** the full word immediately preceding the tag's `<`.
- **Target not published:** `tags = {pending}` (Celso, 2026-11-25; was `{claude, pending}`); content gives `target: "toh3682"` and `text: "Reference Toh 3682 F.111.a"` (the full tag content).
- **Target published** (`works.publicationStatus` `1` or `1.a`): `tags = {claude}`; same `target` and `text`, plus “This text is published. Activate the link from the editor with a mention.”
- The editor turns the comment into a work `mention` when the link is activated.

Example content (unpublished): `<p>target: "toh3682"</p><p>text: "Reference Toh 3682 F.111.a"</p>`.

In a **glossary definition**, the same content goes in a `glossary` comment on the entry (no word anchor).

### Sponsorship comment (decided 2026-11-17)

`[Sponsored by …]` placeholders carry a non-critical comment (rule C-SPONSOR) from pre-ingest into the database, reminding the digital editor to apply the sponsorship before publication.

## Studio write path (`apply-work-edits`)

The 84000 Studio connector exposes `apply-work-edits` (alias `apply-entity-import`, deprecated). It persists Word-derived content into a work and is the likely write path for the passage-ingest skill, instead of raw SQL. **Not yet tried.** (The ingest currently writes with direct SQL: `scripts/ingest_sql.py`.)

- Input: `workUuid` (a work with no passages yet; re-running the same operations is safe) and ordered `operations`:
  - `update_work` (patch on `works`, e.g. `{ "toh": "toh44" }`)
  - `upsert_title` (`content`, `language` such as `bo`/`Bo-Ltn`/`en`/`Sa-Ltn`/`zh`, `type` such as `mainTitle`/`longTitle`/`otherTitle`)
  - `upsert_folio_annotation`
  - `upsert_passage`: `passage` {`label`, `type`, `content`, optional `sort`, `uuid`, `xmlId`} and `annotations` [{`kind`, `start`, `end` (exclusive), `data`, optional `uuid`}]
- Annotation `kind` from a document mapping: `blockquote`, `paragraph`, `indent`, `line-group`, `line`, `span`, `link`, `heading`. When rewriting existing passages, `mention`, `glossary-instance`, `end-note-link`, `inline-title`, `mantra`, `trailer` and `leading-space` must also be sent back, or they are deleted.
- `data` uses the tool's own shape, e.g. `{ "textStyle": "emphasis" }` for span, `{ "href": … }` for link, `{ "level": 2, "class": "section-title" }` for heading. **This differs from the raw jsonb array stored in `passage_annotations.content`** (e.g. `[{"text-style":"emphasis"}]`), so the skill should emit the tool's shape when writing through it.
- Whether the tool can create `comment` annotations and `comments` rows (needed for pending-link and carried-over comments) is not yet known.
- Defaults: `xmlId` defaults to `docx-<sort>`, which also keys the derived passage uuid, so re-runs update rather than duplicate. Note this differs from the `UT22084-042-001-{n}` convention seen in TEI-migrated works. Decide which to use.
- Requires editor permissions. Present the operations to the user for review before calling.
