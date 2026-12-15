# Studio Glossary Builder v2: glossary staging editor (spec for v0)

**Rewrite the whole app.** Remove the old work-selection page, `components/pdf-uploader.tsx`, `components/glossary-search.tsx` and `app/builder`. Keep the stack: Next.js App Router, TypeScript, Tailwind, shadcn/ui, `@supabase/ssr`.

## Purpose

Digital editors at 84000 review the glossary of a translation before it goes into the live `public.glossaries` table. A Python script has already:
- parsed the translator's Word glossary into the staging tables;
- proposed an authority for each entry;
- validated the names of matched entries;
- set default definition decisions.

The editors finish the job in this app, in four steps:

1. **Authorities.** Assign each entry to an existing authority, or mark it as a new authority.
2. **Names.** Check and validate the names. A name that is new to the authority must be double-checked for a typo or mistake.
3. **Definitions.** Compare the entry's definition with the authority's standard definition, and set `definition_rend`.
4. **“Use standard” without a standard.** Where the Word definition says “Use standard” and the authority has no standard definition, copy an entry definition from another publication.

A batch is ready when the view `staging.glossary_promotion_blockers` returns no rows for it.

**Promotion to `public.glossaries` is NOT part of this app.**

## Hard rules

- **Write only to the `staging` schema:** `glossary_batches`, `glossary_entries`, `glossary_names`, `glossary_edges`.
  - Never insert, update or delete anything in `public.*`.
  - The `public` tables are read-only lookups: `authorities`, `names`, `authority_classifications`, `glossaries`, `works`.
- **Sign-in:**
  - Every user signs in with their own 84000 Supabase account (email + password, `supabase.auth.signInWithPassword`).
  - Use only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
  - **Never use a service-role key.**
  - Access is enforced by RLS:
    - read needs `editor.read`;
    - write needs `editor.edit`;
    - deleting a batch needs `editor.admin`.
  - If a query returns a permission error or 0 rows where rows are expected, show “Your account does not have editor access”.
- **Staging tables:** access them with `supabase.schema('staging').from('glossary_entries')`, etc. The `staging` schema is exposed in the Data API.
- **Concurrent edits:** several editors may work at once.
  - Every update of an entry or name row filters on the row's `updated_at` as loaded: `.eq('updated_at', row.updated_at)`, with `.select()` to get the new row back.
  - If 0 rows come back, reload that row and show a toast: “Changed by someone else; reloaded.”
- **Who decided:**
  - Database triggers fill `authority_decided_by` / `_at`, `definition_decided_by` / `_at` and `name_decided_by` / `_at` from the signed-in user. Do not send these columns.
  - A decision whose `*_decided_by` is null was pre-filled by the import script: label it “suggested by import”.
- **House style for display:**
  - Wylie is always lowercase as stored. Never capitalise it, and keep `’` (U+2019) apostrophes.
  - Sanskrit in IAST, shown in italics.
  - Tibetan Unicode (`content_transformed`) is shown in a Tibetan font (Noto Serif Tibetan via `next/font/google`).
- **Comparing name strings:**
  - **Wylie (`Bo-Ltn`) is case-sensitive.** `shA` and `sha` are different names.
  - Other languages compare case-insensitively.
  - Always ignore soft hyphens (U+00AD), repeated spaces, and the difference between `'` and `’`.

## Data model (attached: `20261124_staging_glossary_tables.sql`)

- **`staging.glossary_batches`:** one import of one Word document.
  - Fields: `uuid`, `work_uuid`, `work_xmlid`, `toh`, `source_file`, `status`, `notes`, `created_at`.
  - `status` values: `staged`, `matching`, `in_review`, `ready`, `promoted`, `rolled_back`, `abandoned`.
- **`staging.glossary_entries`:** one Word glossary row.
  - Source:
    - `row_ref` (`term-12`), `table_type` (term / person / place / text), `classification_xmlid` (`eft-term` …);
    - `raw_cells` (jsonb: wylie, sanskrit, skt_source, chinese, translation, definition, alternatives);
    - the normalised cells `wylie`, `sanskrit`, `chinese`, `translation`, `alternatives`;
    - `definition_raw`, `definition_html`, `standard_marker` (none / only / appended);
    - `reference_tags`, `word_comments` (jsonb `[{author, text}]`).
  - Authority decision:
    - `authority_status`: pending, matched, probable, ambiguous, new, accepted, approved_new, rejected;
    - `authority_uuid`;
    - `authority_candidates` (jsonb, see below);
    - `new_authority` (jsonb `{headword, headword_language, label, classification_xmlid}`).
  - Definition decision:
    - `definition_rend`: incompatibleWithStandard, overrideWithStandard, prependWithStandard, appendWithStandard;
    - `definition_source`: own, standard, copied, none;
    - `definition_final` (HTML), `definition_copied_from` (a `public.glossaries.uuid`), `definition_similarity` (0–1).
  - Other: `glossary_xmlid`, `issues` (jsonb `[{rule, severity: 'blocking'|'warning', message}]`), `editor_note`, `updated_at`.
- **`staging.glossary_names`:** one future `public.glossaries` row.
  - Fields: `uuid`, `entry_uuid`, `batch_uuid`, `source_column`, `position`, `language` (Bo-Ltn, Sa-Ltn, zh, Pi-Ltn, en), `content`, `content_transformed`, `term_type` (translationMain / translationAlternative, English only), `attestation`, `gloss_mode`, `verified`.
  - Validation: `name_status` (pending, existing, new_variant, conflict, near_miss, approved_new), `name_uuid`, `conflict_authority_uuid`, `near_miss_of`, `issues`, `updated_at`.
- **`staging.glossary_promotion_blockers`** (view): `batch_uuid`, `entry_uuid`, `row_ref`, `rule`, `message`.
- **`authority_candidates`** items look like this:
  ```json
  {"authority_uuid":"…","headword":"dhyāna","label":"DHYĀNA (bsam gtan)","classifications":["eft-term"],
   "works":86,"score":6,"evidence":{"bo":true,"sa":false,"en":true,"type":true},"has_standard_definition":false}
  ```
- **Read-only `public` tables** (note the quoted camelCase column names):
  - `authorities(uuid, "xmlId", headword, headword_language, label, definition)`;
  - `names(uuid, authority_uuid, language, content, content_transformed)`;
  - `authority_classifications(authority_uuid, "classification_xmlId")`;
  - `glossaries(uuid, work_uuid, authority_uuid, name_uuid, "termType", definition, definition_rend, "glossary_xmlId")`;
  - `works(uuid, toh, "xmlId", title, "publicationStatus")`.

Cross-schema embedding does not work. Fetch related public rows in a second query with `.in('uuid', ids)`, chunked to 100 ids.

Load a whole batch up front: about 900 entries and 2,200 names. Paginate with `.range()` in pages of 1000.

## Screens

### 1. Sign in

An email + password form. After sign-in, go to the batch list. A header shows the user's email and a sign-out button.

### 2. Batch list (`/`)

A table of `staging.glossary_batches`, newest first. Columns:
- Toh;
- work title (from `public.works`);
- source file;
- status badge;
- created;
- entries count;
- open-blockers count (from the view).

Clicking a row opens `/batch/[uuid]`.

### 3. Batch workspace (`/batch/[uuid]`)

**Header:**
- Toh, work title, source file, status.
- A progress bar per step (see each step's “done” rule).
- Blocker count by rule.
- A button **Mark ready for promotion**: enabled only when the blocker view returns 0 rows for the batch. It sets `status = 'ready'`. From `ready`, the button **Reopen** sets it back to `in_review`.

**Tabs**, one per step: **1 Authorities · 2 Names · 3 Definitions · 4 Use standard · Blockers · All entries.**

Each tab is a filterable list (filter by table type, status and a text search over wylie / sanskrit / translation) on the left, and a detail panel for the selected entry on the right.

Keyboard: `j` / `k` move to the next or previous item; `a` accepts the top suggestion where one applies. After an action, move to the next open item.

The detail panel always shows:
- the Word row as written (`raw_cells`, with the definition rendered from `definition_html`);
- Word comments;
- issues (blocking in red, warnings in amber);
- the `editor_note` textarea (saved on blur).

#### Tab 1: Authorities

**Queue:** `authority_status` in (pending, probable, ambiguous, new). A toggle also shows the resolved entries (matched, accepted, approved_new, rejected), so they can be changed.

**Done** when the queue is empty.

**Detail:**
- **Candidates** from `authority_candidates`, best first. Each shows:
  - headword, label, classification, the number of works using it;
  - evidence chips: Tibetan ✓/✗, Sanskrit ✓/✗, English ✓/✗, type ✓/✗;
  - whether it has a standard definition.
- Expanding a candidate loads its names from `public.names` (grouped by language, with the Tibetan script) and its standard definition.
- **Accept** sets `authority_status = 'accepted'` and `authority_uuid` = the candidate. Then run **name validation** and **definition defaults** for the entry (below).
- **Search another authority:** a search box over `public.names.content` (`ilike '%q%'`, limit 30, all languages). Results are grouped by authority (headword, label), and each has an **Accept** button.
- **Mark as new authority:**
  - sets `authority_status = 'approved_new'` and `authority_uuid = null`;
  - shows an editable form for `new_authority`: headword, headword_language (Sa-Ltn / Bo-Ltn / en), label, classification. It is pre-filled from the script's proposal; otherwise headword = first Sanskrit, else Wylie, and label = `HEADWORD (wylie)`.
  - All its names get `name_status = 'approved_new'`, except names in conflict (see Names).
  - Note: the authority itself is created at promotion, so the blocker “approved_new entry has no authority yet” remains until then. Show it as an info note, not an error.
- **Reject** sets `authority_status = 'rejected'` (the entry will not be imported), with a required `editor_note`.
- **Matched** entries show “Matched by import”, with a **Change** button that reopens the candidates.

#### Tab 2: Names

**Queue:** names whose entry has a resolved authority (matched / accepted / approved_new) and whose `name_status` is in (pending, conflict, near_miss, new_variant).

**Done** when no name is in pending / conflict / near_miss. `new_variant` names are listed for a quick check, but they do not block.

**Detail:**
- the name (with language, `term_type`, attestation);
- the entry's other names;
- **all names of the entry's authority in the same language**, with the closest match highlighted.

Actions by status:

| Status | Actions |
|---|---|
| near_miss | Show “Close to existing name **X** — typo?”. **Use existing name X**: set `content` = X's content, `name_uuid` = X's uuid, `name_status = 'existing'`; append to the name's `issues` `{rule:'E-CORRECTED', severity:'warning', message:'Corrected from “old” to “X” by editor'}`. **Keep as a new name**: `name_status = 'approved_new'`. **Edit spelling**: inline edit of `content`, then re-validate. |
| conflict | Show the other authority (headword, label, a link to expand its names). **Keep (homonym; add as a new name of this entry's authority)**: `approved_new`. **The entry belongs to that authority**: go to tab 1 with that authority pre-searched. |
| new_variant | **Approve new name**: `approved_new`. **Edit spelling**. **Use existing name…** (pick from the list). Offer a bulk action: approve all `new_variant` names in the current filter. |
| pending | Run validation now. |

**Name validation** runs per entry once the authority is known; it is the same algorithm as the import script. For each name of the entry (skip names already `existing` or `approved_new` unless re-validating after an edit):
1. Look the name up among the authority's names in the same language (comparison rules above). Found → `existing`, `name_uuid` = that name.
2. Otherwise, for non-English names, look it up in `public.names` (same language, exact content; for non-Wylie also the lowercase and capitalised forms). It belongs to another authority → `conflict`, `conflict_authority_uuid`.
3. Otherwise, for non-English names, fold diacritics and case (NFD, strip combining marks, lowercase). An authority name of the same language whose folded form is equal, or within Levenshtein distance 1 (names of 5 characters or fewer) or 2 (longer), → `near_miss`, `near_miss_of` = that name.
4. Otherwise → `new_variant`.

For an `approved_new` authority, step 1 does not apply; steps 2–4 are against `public.names` only, and a clean result gives `approved_new`.

Write the results with one update per changed name.

#### Tab 3: Definitions

**Queue:** entries with a resolved authority where `definition_source` is null, or where an issue `G-DEFSAME` / `G-NOSTD` is present. A toggle shows all entries.

**Done** when every resolved entry has `definition_source` and `definition_rend`.

**Detail:**
- Side by side:
  - **Word definition** (`definition_html`, plus the `standard_marker` badge);
  - **Standard definition** (`public.authorities.definition` of the authority, rendered as HTML, or “No standard definition”).
- **Similarity:** normalised text similarity of the two (strip tags, lowercase, collapse spaces; a ratio such as `1 − levenshtein / maxLength`, or a diff), shown as a percentage, with a word diff highlighting the differences. Store it in `definition_similarity`.
- A **`definition_rend` radio** with an explanation for each value:
  - `incompatibleWithStandard`: show this entry's own definition only;
  - `overrideWithStandard`: show the standard definition instead (entry definition empty);
  - `prependWithStandard`: standard first, then the entry's text;
  - `appendWithStandard`: the entry's text, then the standard.
- A **`definition_source`** select (own / standard / copied / none), and an HTML editor (a textarea with a preview) for `definition_final`.
- **Defaults** for **Apply suggested** (also applied automatically after an authority is accepted in tab 1, if `definition_source` is still null):

| Word definition | Standard exists | → rend / source / final |
|---|---|---|
| “Use standard” (`standard_marker = 'only'`) | yes | `overrideWithStandard` / `standard` / null |
| “Use standard” | no | leave null → appears in tab 4 |
| own text + “use standard” (`appended`) | yes | `appendWithStandard` / `own` / `definition_html` |
| own text + “use standard” | no | `incompatibleWithStandard` / `own` / `definition_html` + warning |
| own text | yes | `incompatibleWithStandard` / `own` / `definition_html`; if similarity ≥ 0.9, suggest `overrideWithStandard` |
| own text | no | `incompatibleWithStandard` / `own` / `definition_html` |
| empty | — | leave null; the editor must write one or choose `none` |

- Choosing `overrideWithStandard` when the authority has no standard definition is not allowed: disable it, with a tooltip.

#### Tab 4: Use standard (no standard available)

**Queue:** entries with `standard_marker = 'only'`, a resolved authority whose `public.authorities.definition` is empty, and `definition_source` null.

**Done** when the queue is empty.

**Detail:**
- **Definitions of the same authority in other publications:** `public.glossaries` where `authority_uuid` = the entry's authority, `"termType" = 'translationMain'`, `definition` is not null, and `work_uuid` ≠ this batch's work.
  - Fetch `works` for those `work_uuid`s (Toh, title, `"publicationStatus"`).
  - Group identical definitions (normalised text). Show each distinct wording once, with the list of works using it, its count, and whether any of those works is published.
  - Sort: published first, then by count, then by length.
- **Copy this definition** sets:
  - `definition_source = 'copied'`;
  - `definition_copied_from` = the `glossaries.uuid` of one row with that wording (prefer a published work);
  - `definition_final` = that definition HTML;
  - `definition_rend = 'incompatibleWithStandard'`.

  Show the provenance afterwards: “Copied from Toh N, *Title*”.
- **Edit after copying:** the editor may adjust the text. `definition_copied_from` is kept, and the provenance stays visible.
- **Write a new definition:** `definition_source = 'own'`, `definition_rend = 'incompatibleWithStandard'`, with the editor's HTML.
- **No definition:** `definition_source = 'none'`, `definition_rend = 'incompatibleWithStandard'`, `definition_final = null`, with a required `editor_note`.
- A checkbox **Propose this wording as the authority's standard definition** appends an issue `{rule:'G-PROPOSE-STD', severity:'warning', message:'Editor proposes this definition as the standard for <headword>'}`. It is only a proposal; nothing is written to `public`.
- If no other publication has a definition, say so, and offer “Write a new definition” or “No definition”.

#### Blockers tab

The rows of `staging.glossary_promotion_blockers` for the batch, grouped by rule. Each row links to the right tab and entry:
- G-AUTHORITY → tab 1;
- G-NAME → tab 2;
- G-NODEF → tab 3 or 4;
- G-MAIN / G-XMLID / other → All entries.

Refresh after every write.

#### All entries tab

A dense table of every entry: row_ref, wylie, sanskrit, translation, authority status, headword of the chosen authority, names summary (counts by status), definition source/rend, and a blockers count. CSV export of the table.

## Look and feel

- A clean, dense, work-focused UI: neutral palette, one accent colour.
- Status badges:
  - green: matched / accepted / existing;
  - blue: approved_new;
  - amber: probable / new_variant / near_miss;
  - red: ambiguous / conflict / blocking.
- Use toasts for saves and errors, and skeleton loaders. Desktop-first; it must work at 1280 px.
- Title: **84000 Glossary Builder**. Subtitle: “Staging review”.

## Out of scope (do not build)

Uploading or parsing Word files (the Python script does that), promotion to `public.glossaries`, creating authorities or names in `public`, and editing any `public` table.
