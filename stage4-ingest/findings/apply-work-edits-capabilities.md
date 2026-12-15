# Can the ingest write only through `apply-work-edits`?

Checked 2026-11-24 against `84000-apps` `origin/main` (`178d5bc7`, 2026-11-13): `libs/lib-agent/src/lib/tools/write/apply-work-edits.ts`, `libs/data-access/src/lib/work-edits/`, `libs/data-access/src/lib/types/annotation/import.ts`, `libs/lib-agent/reference/import-model/annotations.md`, `libs/lib-agent/skills/docx-import/SKILL.md`.

**Answer: not entirely.** It covers most of the ingest, but four things it cannot write, and two of them (lists/tables, comments) are core to our decisions.

## What the ingest needs vs what the tool does

| Ingest output | `apply-work-edits` | Notes |
|---|---|---|
| Passages (all sections, endnotes, headers) | ✅ `upsert-passage` | Written in chunks (not all-or-nothing). Default `xmlId` `docx-<sort>`; we can send our own `xmlId` / `uuid`. |
| `paragraph`, `blockquote`, `indent`, `line-group`, `line`, `heading`, `span` (emphasis, text-bold, underline, small-caps), `link` | ✅ | Tool's `data` shape, not the stored jsonb (`{textStyle}`, `{level: 2, class}`, `{href}`). |
| Folio / bampo / volume markers → `mention` | ✅ | `linkType: folio`, `subtype` `bampo` / `volume` + `text`. Zero-length. |
| Endnote markers → `end-note-link` | ✅ | Needs the endnote passage uuid: send explicit passage uuids, or derive them first. |
| `leading-space` (`<break>`), `trailer`, `mantra`, `inline-title` | ✅ | |
| Titles (nine slots + additional) | ✅ `upsert-title` | Upsert by (type, language); untyped-language titles by (type, content). |
| `works.restriction` (Tantra checkbox) | ✅ `update-work` | |
| `folio_annotations.source_description` | ⚠️ `upsert-folio-annotation` | **Updates existing `annotation_type = work` rows only**; warns and writes nothing if none exists. |
| Glossary entries | ✅ `upsert-glossary-entry` | Creates entries + authorities in one transaction. But it writes **live** glossary entries, not our planned **staging** rows (skill 3). |
| **Lists** (`list`, `list-item`, `list-item-style`, nesting) | ❌ | No importer. Unsupported kinds are **dropped silently**. The docx-import skill flattens lists to text and says so in the preview. |
| **Tables** (`table`, `table-body-row`, `-header`, `-data`) | ❌ | Same: dropped silently. |
| `internal-link`, `abbreviation` / `has-abbreviation` | ❌ | Internal links go in as ordinary `link`. |
| **Database comments** (Word comments, Claude flags, pending-link comments, sponsorship) | ❌ | No MCP tool writes `comments` rows or `comment` annotations. Write code exists in `data-access/src/lib/comment/` (used by the editor UI) but is not exposed as a tool. The passage save appears to keep existing comment anchors (`save.spec.ts` "keeps a comment anchor"), to confirm locally. |
| Bibliography (`bibliographies`) | ❌ | No write op. Read only (`list-work-bibliographies`). |
| Target work with existing passages | ⚠️ | docx-import skill: "re-import of a work that already has content is not supported yet". The target work must have no passages, so test on an empty work (check whether Toh 60 already has passages before seeding it locally). |

## Other constraints

- **Order and atomicity:** groups commit work metadata → passages → glossary. A failure stops later groups; earlier ones stay. `dryRun: true` plans everything against stored state without writing: use it first.
- **Permission:** `editor.edit` on the calling account.
- **Locally**, the write tools are served by `web-main` at `/mcp` (`apps/web-main/src/app/mcp/route.ts`), i.e. `http://localhost:4200/mcp`. Celso's clone is on `feat/qa-glossary-check` (2026-11-04), which predates `apply-work-edits` (it only has `apply-entity-import`). **Update to `main` and restart `web-main`** before testing. The local user needs `editor.edit` (`infra/scripts/grant-local-role.sh`).
- A mismatch in the old `apply-entity-import` (on the Nov 4 branch): the tool accepts `upsert_folio_annotation` but the writer reads `update_folio_annotation`, so source description is never written. Not checked on `main`'s alias path; use `apply-work-edits`.

## Options

1. **Hybrid:** `apply-work-edits` for everything it supports; a small, separate, reviewed SQL step (or a new tool) for lists, tables, comments and bibliography. Lists/tables must be written **after** the passage upsert, and a later `upsert-passage` of the same passage would delete them (absent kinds are deleted), so re-runs must re-apply them.
2. **Extend the tool** in `84000-apps`: add importers for `list` / `list-item` / `table*` and an `add-comment` op (code already exists in `data-access/src/lib/comment/`), plus a bibliography op. Cleanest long-term; needs a PR and release.
3. **Tool only, accept losses:** lists and tables flattened, comments delivered as a report instead of database comments, bibliography entered by hand. Conflicts with decisions already made (lists/tables as annotations; Word comments and flags as database comments).
