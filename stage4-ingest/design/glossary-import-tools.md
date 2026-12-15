# Glossary import tools: upload script and staging editor (2026-11-25)

There are two tools for the glossary import (`design/glossary-import-plan.md`), both working on the production staging tables (`schema/glossary-staging.md`):

1. **`scripts/glossary_stage_upload.py`** parses a vetted Word glossary, pre-matches it, and uploads it to `staging.glossary_*`. Jeff runs it on his machine.
2. **Studio Glossary Builder v2** is a Next.js app built with v0, where digital editors review the staged batch. It is a complete rewrite of the `84000/studio-glossary-builder` repo / `v0-glossary-builder` Vercel project. Spec: `design/glossary-editor-spec.md`.

## One-time setup (Jeff)

- **Expose the `staging` schema in the Data API.** In the Supabase Dashboard → Project Settings → Data API → *Exposed schemas*, add `staging`.
  - Both the script (service_role over the Data API) and the app (editors' sessions) need it.
  - Grants and RLS are already in place, and `anon` has no access.
- **The app's Vercel project** needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The old builder already had them. No service-role key.

## Upload script

```bash
pip install requests lxml pyewts          # pyewts optional: Tibetan Unicode for content_transformed
export SUPABASE_URL=https://ivwvvjgudwqwjbclvfjy.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=...      # from the Dashboard; never paste it into a chat
python3 glossary_stage_upload.py toh60_vetted.docx --toh 60 --dry-run --out toh60_stage.json   # check first
python3 glossary_stage_upload.py toh60_vetted.docx --toh 60 --out toh60_stage.json             # upload
```

`glossary_parse.py` must sit in the same folder.

**Options:**
- `--work-uuid`: give the work by uuid instead of `--toh`.
- `--replace`: delete the work's earlier unpromoted batch first.
- `--created-by <your auth uid>`: recorded on the batch.
- `--offline`: no database access.
- `--allow-tracked-changes`: test runs only.

**What it does:**
- **Refuses:**
  - a document with tracked changes;
  - G-STRUCT problems;
  - a work that already has an unpromoted batch (unless `--replace` is given).
- **Writes:**
  - reads `public.*` only, and writes `staging.*` only;
  - one batch per run (status `in_review`);
  - one entry per Word row;
  - one name per variant (Bo-Ltn, Sa-Ltn, zh/Pi-Ltn, en). The first Translation rendering is `translationMain`.
  - If an insert fails, the batch is deleted again.
- **Normalises:**
  - curly apostrophes in Wylie;
  - soft hyphens removed;
  - `glossary_xmlId` = `{work xmlId}-{n}`, numbered after any live entries of the work.
- **Pre-match** (the `glossary_match.py` v1 rules):
  - candidates come from `public.names` (Bo-Ltn exact, so **Wylie stays case-sensitive**; Sa-Ltn exact plus lowercase and capitalised forms);
  - scoring: Tibetan +3, Sanskrit +2, English +2, classification +1;
  - statuses: `matched` / `probable` / `ambiguous` / `new`;
  - new entries get a proposed `new_authority` (headword = Sanskrit, else Wylie).
- **Names** of matched entries:
  - `existing` (with `name_uuid`);
  - `new_variant`;
  - `conflict` (the name belongs to another authority);
  - `near_miss` (diacritic- and case-folded Levenshtein ≤ 1 for names of 5 characters or fewer, else ≤ 2), flagged as a possible typo, never corrected.
- **Definitions** of matched and new entries:
  - “use standard” + standard → `overrideWithStandard` / standard;
  - own text + “use standard” + standard → `appendWithStandard`;
  - own text → `incompatibleWithStandard` / own, with a similarity score and a warning at ≥ 0.9;
  - “use standard” with no standard → left open, with issue G-DEFCOPY (step 4 in the editor).
- **Decision audit:** script defaults leave `*_decided_by` null, which marks them as suggested by the import. Editors' decisions are stamped by the triggers.

**Tested** (2026-11-25) on the scratch PostgreSQL 16 behind a real PostgREST 12.2.3, with production reference data for 120 Toh 60 rows (415 authorities, 3,191 names, read-only export):
- All 862 rows and 2,169 names were uploaded.
- In the 120-row subset: matched 84, probable 23, ambiguous 9, new 4.
- `term-41` (*dhāyana*) → probable on *dhyāna*.
- `person-1` → matched, `overrideWithStandard`.
- `place-1` → matched, G-DEFCOPY.
- Near-misses found: `rgyal rig` ~ `rgyal rigs`, `lha bu` ~ `lha’i bu`, `sum cu rtsa gsum pa’i gnas` ~ `… lha’i gnas`.
- A second run was refused; `--replace` deleted and restaged.
- The blocker view gave G-AUTHORITY / G-NODEF / G-NAME as expected.

## Editor app (v0 rewrite)

**Built 2026-11-25:**
- v0 chat: https://v0.app/chat/8yvgvsDhu9p (`v0-max`).
- GitHub PR: [84000/studio-glossary-builder#13](https://github.com/84000/studio-glossary-builder/pull/13).
- The type-check and production build pass.
- Not yet tested against live data: it needs the `staging` schema exposed and a staged batch.

**Layout:** about 4,000 lines.
- `lib/data.ts`: reads, plus writes guarded by `updated_at`; writes go to `staging` only.
- `lib/review.ts`: name validation and definition defaults, mirroring the script.
- `lib/text.ts`: comparison, folding, Levenshtein, diff.
- `components/workspace/*`: one component per tab.
- Writes were audited (2026-11-25): only `guardedUpdate` (glossary_entries / glossary_names) and `updateBatchStatus`, all through `supabase.schema('staging')`.

The four steps Jeff asked for (2026-11-25):
1. assign authorities (existing, or new);
2. check names, with a typo double-check for new names;
3. compare definitions with the standard and set `definition_rend`;
4. “use standard” with no standard → copy an entry definition from another publication (with provenance).

There are also a Blockers tab (`staging.glossary_promotion_blockers`) and an All entries table. *Mark ready* is enabled at 0 blockers.

**Rules the app follows:**
- Editors sign in with their own accounts, and RLS applies (`editor.read` / `editor.edit` / `editor.admin`).
- It writes only to `staging`, with optimistic concurrency on `updated_at`.
- Promotion to `public.glossaries` is out of scope.

**Sign-in (2026-11-25):**
- Editors sign in with their @84000.co Google account. Email and password remain as a fallback.
- Non-84000.co accounts are signed out.
- Merged in PRs #13 (app), #14 (Google sign-in) and #15 (PKCE fix).
- **The PKCE fix:** `@supabase/ssr` 0.8.0 `createBrowserClient` forces `detectSessionInUrl: true`, so the callback must use the session from `getSession()` rather than call `exchangeCodeForSession` a second time.
- **Supabase settings:** Google sign-in was already enabled (57 users). The only change needed is the redirect URL `https://v0-glossary-builder.vercel.app/auth/callback**`. Do not change the Site URL; other apps use it.
- Jeff signed in successfully on 2026-11-25.
- The upload script reads `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` from a `.env` in its folder or any parent folder (e.g. `~/glossary_builder/.env`).
- `staging` was added to the Data API exposed schemas on 2026-11-25.
- Toh 60 dry run against production: 260 matched / 104 probable / 48 ambiguous / 450 new.

**Rule: allowed public reads (Jeff, 2026-11-25).** The upload script and the app read only these public tables:
- `public.glossaries`
- `public.authorities`
- `public.names`
- `public.authority_classifications`
- `public.works`
- `public.passages` (app only; approved 2026-11-25 for the translation search)
- `public.tibetan_works_folios` (app only; a materialized view; approved 2026-11-25 for the Tibetan source search)

They never read any other public table, and in particular never a `migration_*` table, which belongs to a different workflow.

The 936 authorities whose `label` is the placeholder `migration_glossaries_import` (auto-created by that migration, with no classification) have their label treated as empty. The script stores null, and the app shows "no label". App change: PR #16.

**Editor feedback round (2026-11-25), Jeff's ranked list:**
1. **Alternatives looked dropped.** They were imported (e.g. term-84 “lord of the asuras”) but only shown in the raw Word row.
2. Candidate cards need entry definitions from other works, with reader links.
3. The same for authority search results.
4. Show the Word definition at the top of the entry.
5. Make the entry type editable.
6. Bulk approve.
7. Edit the definition on any entry.
8. A Tibetan eText string search.
9. A search of the ingested translation.

**Status:**
- **#1–7: PR #17.** Reader link pattern: `https://84000.co/entity/glossary/{glossaries.uuid}`.
- **#8–9: requested in the next PR.** Sources: `tibetan_works_folios` (Toh 60: 334 folios) and `passages` (Toh 60 has none yet).

**Deferred by Jeff:**
- A critical pre-ingest flag for comma-separated renderings in the Translation column (Toh 60 has 14). They belong in Alternatives or in separate rows.
- The matching change to the upload script.
- Jeff will fix the Toh 60 Word glossary and re-import it.

**Known gap:** an `approved_new` entry keeps the blocker “approved_new entry has no authority yet” until promotion creates the authority. Promotion (create authorities and names, then insert `glossaries`) is the next tool to build.
