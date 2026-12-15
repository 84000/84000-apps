# Glossary staging tables (`staging` schema)

Migration: `sql/20261124_staging_glossary_tables.sql` (v1.1). Tests: `sql/test_staging_glossary_tables.sql` (constraints, blocker view) and `sql/test_staging_glossary_access.sql` (RLS, decision audit). Plan: `design/glossary-import-plan.md`.

**Status: live in production (`ivwvvjgudwqwjbclvfjy`).** Applied 2026-11-24 by Jeff in the Supabase SQL Editor, under the production-write exception Jeff approved for these tables only. Verified read-only the same day (see *Verified in production*). All tables are empty.

- Editors work in these tables directly.
- **Not** part of the `infra` repo migrations (Jeff, 2026-11-24). A local stack after `make reset` does not have them; re-apply the file by hand there if needed (idempotent).
- Everything else in production stays read-only.
- **`public.stg_glossaries`** (empty, same shape as `glossaries`; predates this work): **left as it is** (Jeff, 2026-11-24). The glossary import does not use it, and nothing is done to it.

The `staging` schema already existed (it holds `translation_memory` and some temp tables).

## Why two levels

A Word glossary row is **one entry with several names**. `public.glossaries` stores **one row per name**. So:

| Table | One row per | Holds |
|---|---|---|
| `staging.glossary_batches` | import run (one vetted .docx, one work) | source file + sha256, parser / matcher versions, status `staged → matching → in_review → ready → promoted` (or `rolled_back` / `abandoned`) |
| `staging.glossary_entries` | Word glossary row (`term-12`, `person-3` …) | raw cells as written; normalised cells; table type → classification; standard-definition marker; reference tags; Word comments; **authority decision** (status, uuid, candidates, proposed new authority, who/when); **definition decision** (`definition_rend`, source own/standard/copied/none, final HTML, copied-from row, similarity, who/when); `glossary_xmlId`; translation hits; issues |
| `staging.glossary_names` | name of an entry = **future `public.glossaries` row** (its `uuid` is kept on promotion) | language, content, Tibetan Unicode; `term_type`, `attestation`, `gloss_mode`, `verified` (same controlled values as `glossaries`); **name validation** (status, `name_uuid`, conflicting authority, near-miss form, who/when); output `xmlId` / `name_xmlId` |
| `staging.glossary_edges` | link between two staged entries | → `public.glossary_edges` on promotion; `reason` (e.g. the Word comment that asked for it) |

## Constraints: same as `glossaries`, resolved progressively

- **Same FK targets** as `public.glossaries`: `works`, `authorities`, `names` (and `glossaries` for a copied definition's source, `auth.users` for decision makers). `authority_uuid` and `name_uuid` are **nullable**: they are what validation fills in.
- **Same controlled values:** `termType` (`translationMain` / `translationAlternative`), `attestation` (7 values), `glossMode` (`match` / `marked`), `definition_rend` (4 values), `verified` (`true` / `false`). Languages are limited to `Bo-Ltn`, `Sa-Ltn`, `zh`, `Pi-Ltn` and `en`; classifications to `eft-term` / `-person` / `-place` / `-text`.
- **Workflow rules enforced by the database:**
  - at most one `translationMain` per entry;
  - `term_type` on English names only, and always there;
  - a `matched` / `accepted` entry must have an authority;
  - a `copied` definition must name its source row;
  - an `existing` name must have a `name_uuid`;
  - row refs unique per batch;
  - `glossary_xmlId` unique per work.
- **`staging.glossary_promotion_blockers`** (view, `security_invoker = true`) lists every reason an entry cannot yet be promoted:
  - authority not resolved;
  - an approved new authority not yet created;
  - no definition decision;
  - no `translationMain`;
  - no `glossary_xmlId`;
  - names that are pending, in conflict or near-miss;
  - any issue marked `blocking`.

  **A batch is ready when the view returns no rows for it.**
- Deleting a batch deletes everything staged under it (rollback before promotion).

## Decision audit (triggers)

- `glossary_entries_touch` → `staging.glossary_entries_audit()`: sets `updated_at`; when the authority status or uuid changes, sets `authority_decided_by` / `_at`; when `definition_rend`, `definition_source` or `definition_final` changes, sets `definition_decided_by` / `_at`.
- `glossary_names_touch` → `staging.glossary_touch_updated_at()`: sets `updated_at`; when `name_status` or `name_uuid` changes, sets `name_decided_by` / `_at`.
- `*_decided_by` = `auth.uid()` of the editor making the change. A script running as `service_role` (no `auth.uid()`) keeps whatever value it writes explicitly.

## Status values

| Column | Values |
|---|---|
| `glossary_entries.authority_status` | `pending` → matcher sets `matched` / `probable` / `ambiguous` / `new` → editor sets `accepted` (probable / ambiguous resolved), `approved_new` (create), `rejected` |
| `glossary_names.name_status` | `pending` → `existing` (name under that authority) / `new_variant` / `conflict` (name belongs to another authority) / `near_miss` (likely typo of an existing name) → editor sets `approved_new` |
| `glossary_entries.standard_marker` | `none` / `only` (“Standard definition.”, “use standard”) / `appended` (own text + “use standard definition”) |
| `glossary_entries.definition_source` | `own` / `standard` / `copied` (with `definition_copied_from`) / `none` |

## Access

Same rules as `public.glossaries`. RLS is on for all four tables, with four policies each (16 in total), all for `authenticated`:

| Action | Permission |
|---|---|
| read | `authorize('editor.read')` |
| insert, update | `authorize('editor.edit')` |
| delete | `authorize('editor.edit')`; **`glossary_batches`: `authorize('editor.admin')`** (a batch delete cascades) |

- Grants: `select, insert, update, delete` on the tables and `select` on the view to `authenticated` and `service_role`; `usage` on the schema to both. **No grants to `anon`.**
- With the current role permissions, editors and admins can read and edit, translators can read and edit, and only `editor.admin` can delete a batch.
- The Claude Digital Editor Agent account (role `reader`) has none of these permissions, so it cannot read staging through the app. Claude's import scripts would write as `service_role` (bypasses RLS) and set `*_decided_by` explicitly where needed.

## Verified in production (2026-11-24, read-only notebooks)

- 4 tables + 1 view; RLS on all 4 tables; 4 policies each, with the expressions above.
- Columns: batches 14, entries 38, names 23, edges 3, view 5.
- 44 constraints (all checks, FKs, PKs and uniques), 13 indexes (including `glossary_names_one_main` and `glossary_entries_glossary_xmlid_key`).
- Both triggers present, bound to the right functions.
- ACLs: `authenticated` and `service_role` `arwd` on the tables, `r` on the view, `U` on the schema; nothing for `anon`.
- View option `security_invoker=true`.
- All tables empty; the blocker view runs (0 rows).

## Tested (scratch PostgreSQL 16 with stubs, 2026-11-24)

Constraints (`test_staging_glossary_tables.sql`):
- Applied twice without error.
- The Toh 60 `term-41` example (bsam gtan / *dhyāna* / concentration, “Standard definition.”) gives 6 blockers before decisions and 1 after (the Sanskrit near-miss).
- 8 bad writes rejected: second `translationMain`, English name without `term_type`, unknown attestation, copied definition without source, matched entry without authority, duplicate row ref, unknown table type, non-existent `name_uuid`.
- Batch delete cascades.

Access (`test_staging_glossary_access.sql`, with stubbed `auth.uid()` and `authorize()`):
- An editor's authority decision is attributed to the editor's uid, with a time.
- An editor without `editor.admin` cannot delete a batch (0 rows).
- A read-only user sees rows but cannot update (0 rows) or insert (error).
- A user with no permission sees 0 rows in the tables and the view.
- `anon`: “permission denied for schema staging”.
- An admin's batch delete cascades.

## Re-applying (local stack only)

From a shell that reaches the local database (Claude Code on Celso's Mac):

```bash
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 \
  -f sql/20261124_staging_glossary_tables.sql
```

The test files insert stub rows; run them only on a scratch database.

## Open questions

1. The remaining plan questions (auto-accepting matched rows, new-authority approval, copied definitions, promoting a definition to standard, append vs prepend, `termType`, the 5,355 legacy rows): see `design/glossary-import-plan.md`.
