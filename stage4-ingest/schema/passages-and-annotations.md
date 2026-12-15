# Schema: `passages` and `passage_annotations`

Source: DDL supplied by Jeff, 2026-11-13. These are the target tables for the Word-ingest skill. The working example is Toh 60.

## `public.passages`

One row per passage. A passage holds a paragraph or a section heading, but passage boundaries do not correspond one-to-one with Word paragraphs.

| column | type | notes |
|---|---|---|
| `uuid` | uuid PK | default `gen_random_uuid()` |
| `work_uuid` | uuid | FK → `works.uuid` (on update/delete cascade) |
| `toh` | text | e.g. `toh60`. **Decided 2026-11-17:** null unless the work has two distinct versions of a passage depending on the Toh variant (to be fine-tuned). Null for Toh 60. |
| `xmlId` | text | indexed; quoted identifier (camelCase) |
| `label` | text | also feeds `search_tsv` |
| `sort` | integer | order within work |
| `parent` | text | parent reference (text, not FK): the xmlId of the section/heading the passage sits under. Introduction scheme decided 2026-11-17: see `schema/data-conventions.md` |
| `type` | text | e.g. `summary` (a partial index exists for `type = 'summary'`) |
| `content` | text | plain text of the passage |
| `content_tsv` | tsvector | generated: `to_tsvector('english', content)` — **do not insert** |
| `search_tsv` | tsvector | generated: `'simple'` + `immutable_unaccent(content || ' ' || label)` — **do not insert** |

Indexes: `(work_uuid, sort) WHERE type='summary'`, `work_uuid`, `xmlId`, `(work_uuid, uuid)`, GIN on both tsvectors.

Triggers: statement-level after INSERT/UPDATE/DELETE → `touch_draft_status_by_work_uuid()`. Any write changes the work's draft/publish status.

## `public.passage_annotations`

One row per annotation (a span or point within a passage). Word template styles map to these.

| column | type | notes |
|---|---|---|
| `uuid` | uuid PK | default `gen_random_uuid()` |
| `created_at` | timestamptz | default `now()` |
| `passage_uuid` | uuid NOT NULL | FK → `passages.uuid`, **ON DELETE RESTRICT**, so annotations must be deleted before their passages |
| `passage_xmlId` | text | denormalized copy of the passage's xmlId |
| `toh` | text | denormalized |
| `type` | text NOT NULL | annotation type (vocabulary to be catalogued) |
| `start` | bigint NOT NULL | offset into `passages.content` (unit to confirm: chars vs. code points vs. UTF-16) |
| `end` | bigint NOT NULL | quoted identifier (`"end"` is reserved) |
| `content` | jsonb NOT NULL | type-specific payload (shapes to catalogue per type) |

Indexes: `created_at desc`, `passage_uuid`, GIN `content jsonb_path_ops`.

Triggers: statement-level after INSERT/UPDATE/DELETE → `touch_draft_status_by_passage()`.

## Implications for the ingest skill

- Never write `content_tsv` or `search_tsv`; they are generated.
- Re-ingest order: delete annotations, then passages (RESTRICT FK), then insert passages, then annotations.
- Batch writes: triggers are statement-level, so one multi-row INSERT fires each trigger once.
- `start`/`end` must index into the final `content` string exactly. Any text normalization (smart quotes, whitespace) **and the removal of inline tags** (`<q>`, `</q>`, `<break>`, `<Reference Toh …>`) must happen before offsets are computed.

## Open questions (answer from existing data once Supabase connects)

1. Full vocabulary of `passages.type` and `passage_annotations.type`, with counts.
2. The `content` jsonb shape for each annotation type.
3. `xmlId` and `label` conventions (e.g. `UT22084-…`, `1.1`, `p.3`). (`parent` for the Introduction: decided.)
4. The offset unit for `start`/`end`, and whether `end` is exclusive.
5. Whether zero-width (point) annotations have `start = end` (e.g. folio refs, notes).
6. The mapping from Word template style names to annotation types.
