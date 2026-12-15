# Glossary Builder: editor feedback from the Toh 60 review (2026-12-10)

Feedback from the first full editor pass over the Toh 60 batch. Toh 60 is verified and ready to import. Nothing here blocks it, apart from the name *yan lag brgyad ldan* (item 5), which can also be removed after import.

Checked against `design/glossary-editor-spec.md`, `sql/20261124_staging_glossary_tables.sql` (v1.1) and `scripts/glossary_stage_upload.py`. The live database was not queried for this triage.

**Decisions (Jeff, 2026-12-10):**
- A definition that differs from the standard only in final punctuation counts as identical (item 2).
- A blank term or text whose authority has a standard definition defaults to “use standard” (item 4).

## Summary

| # | Request | Where | Cause | Fix |
|---|---|---|---|---|
| 1 | A typed `'` should match `’` in Wylie searches | App | The Tibetan Source tab normalises apostrophes. The authority and name searches do not. | Search for both forms in every name search (below). |
| 2 | An entry definition identical to the standard → recommend `overrideWithStandard`. Below 100% → confirm, as now. | Script + app | Today ≥ 0.9 gives the same G-DEFSAME warning whether or not the texts are identical. | Separate rules for identical and near-identical definitions (below). |
| 3 | Person and place entries are never auto-`matched` | Script | `decide()` returns `matched` for any strong match with the right type. Homonymous people and places are common. | Person and place → `probable`. Term and text unchanged. |
| 4 | Person and place need a definition. Term and text may be blank. | View + app | G-NODEF fires for every type until a decision is made. `none` is allowed for every type, which is the wrong way round. | Blank term or text → standard if one exists, else `none`. Person or place with no definition → blocker. |
| 5 | Add or remove names on an entry | App | Not built. RLS already allows insert and delete (`editor.edit`). | Add-name and remove-name actions (below). |
| 6 | Authority search details sometimes show no works (*aniyata* → Toh 10 and Toh 12 are missing) | App (and data?) | Not confirmed. Two candidate causes, below. | Diagnose with the query below, then fix. |
| 7 | Tibetan name with 0 hits in the eText → blocker the editor can override | App | Not built | New rule G-TIBHITS (below). |
| 13 | A rejected entry (`place-55`, Jambu River) still shows “No definition decision” | View | The blocker view does not exclude rejected entries. | Exclude `rejected` entries from the view. |
| — | “519 blockers” where 517 are new authorities | View + app | “approved_new entry has no authority yet” is counted as a blocker. Promotion resolves it. | Separate rule G-NEWAUTH, shown as info and left out of the count and the ready check. |

## Details

### 1. Apostrophes in search

In the authority search (“Search another authority”) and the name searches, search for both apostrophe forms: `content.ilike.%q’%` OR `content.ilike.%q'%`. Do not only convert the query, because `public.names` stores Wylie with either form. The upload script also looks up both. The same applies to English and Sanskrit: a straight apostrophe is never a meaningful difference, so this is harmless there.

Reuse the Tibetan Source tab's helper so that every search behaves the same.

### 2. Identical vs near-identical definitions

Identity is measured on normalised text. Start from what `similarity()` already does: strip tags, lowercase, collapse whitespace. Then also:
- fold quote styles (`'"` vs `’”`);
- strip final punctuation (`.,;:!?` and closing quotes at the end), so that a missing or different final full stop still counts as identical (Jeff, 2026-12-10).

The script and the app use the same normalisation.

- **Identical (1.000 after normalisation):**
  - The script defaults to `overrideWithStandard` / `standard` / `definition_final = null`, with issue G-DEFSAME: “Identical to the standard definition: standard used; the entry definition will be removed.”
  - In tab 3, the app shows **Use standard (recommended)** as the primary action.
  - The entry stays in the tab 3 queue, because G-DEFSAME is present.
- **0.9 to under 1.0:** unchanged. The script keeps the editor's own text with a G-DEFSAME warning, and the editor confirms that the difference is intended.

### 3. Matching: person and place

In `glossary_stage_upload.py` `decide()` (and the same rule in `glossary_match.py`):

```python
elif strong and ev['type']:
    if entry['table_type'] in ('term', 'text'):
        status = 'matched'
    else:
        status = 'probable'
        notes.append('Person/place: exact match, but distinct authorities often share a name. Confirm.')
```

`probable` entries skip name validation and definition defaults at import. The app runs both when the editor accepts the entry, so nothing else changes. If the app ever re-runs matching, it applies the same rule.

### 4 and 13. Blocker view changes (v1.2)

```sql
-- outer filter: rejected entries are not promoted, so they have no blockers
... cross join lateral ( ... ) b
where e.authority_status <> 'rejected';

-- replace the approved_new branch
select 'G-NEWAUTH', 'New authority: created at promotion'
 where e.authority_status = 'approved_new' and e.authority_uuid is null

-- new branch: person and place need a definition for disambiguation
union all
select 'G-NODEF', 'Person/place needs a short disambiguating definition (e.g. “Name of a city.”)'
 where e.table_type in ('person', 'place')
   and e.definition_source is not null
   and e.definition_rend not in ('overrideWithStandard', 'prependWithStandard', 'appendWithStandard')
   and nullif(btrim(regexp_replace(coalesce(e.definition_final, ''), '<[^>]+>', '', 'g')), '') is null
```

**App changes:**

- The blocker count and the **Mark ready** check ignore G-NEWAUTH. The Blockers tab lists those entries under a separate “Info: new authorities” heading.
- Tab 3 and tab 4: **No definition** is disabled for person and place entries, with a tooltip.

**Defaults for a blank Word definition** (script and app; decided by Jeff, 2026-12-10):

| Type | Standard exists | → rend / source / final |
|---|---|---|
| term or text | yes | `overrideWithStandard` / `standard` / null |
| term or text | no | `incompatibleWithStandard` / `none` / null (no blocker) |
| person or place | yes | `overrideWithStandard` / `standard` / null |
| person or place | no | left open → G-NODEF blocker until the editor writes or copies a definition |

These replace the “empty” row of the defaults table in `design/glossary-editor-spec.md` (tab 3). For person and place, a standard definition counts as a disambiguating definition.

**Note on item 13:** under v1.1, a rejected entry would also show “Authority not resolved (status rejected)”. Jeff saw only the G-NODEF row, so the live view or the app's “remove” action may differ from v1.1. Check the live view definition before applying v1.2.

### 5. Add and remove names

In the Names tab and the entry detail:

- **Remove name:** deletes the `staging.glossary_names` row, after a confirmation. You cannot remove the only `translationMain`; promote another English name first. The app appends an entry issue `{rule:'E-NAMEREMOVED', severity:'warning', message:'Removed Bo-Ltn “…” (editor)'}` so the removal stays visible.
- **Add name:**
  - fields: language (Bo-Ltn, Sa-Ltn, zh, Pi-Ltn, en), content (Wylie normalised to `’`), attestation, and for English the term type (`translationAlternative` by default);
  - `source_column` follows the language; `position` = max + 1;
  - after the insert, run name validation for the new row.
- Both use the existing RLS (`editor.edit`). The unique constraint `(entry_uuid, language, content)` rejects duplicates; show it as “Name already on this entry”.

**Toh 60 now:** to remove the name before import, delete it by hand:

```sql
delete from staging.glossary_names n
 using staging.glossary_entries e
 where n.entry_uuid = e.uuid
   and e.batch_uuid = '<toh60 batch uuid>'
   and e.translation = 'eightfold path'
   and n.language = 'Bo-Ltn' and n.content = 'yan lag brgyad ldan';
```

### 6. *aniyata*: works missing from the authority details

The authority and its English names are found, but no works. The Scholar's Room glossary search shows Toh 10 and Toh 12. Two likely causes:

- **(a) Duplicate authorities:** the Toh 10 and Toh 12 `glossaries` rows point to a different authority with the same names, and the search returned the one that has no glossary rows.
- **(b) A filter in the details panel:** PR #17 added entry definitions from other works. If the panel lists only `glossaries` rows with a non-null definition, it hides works whose rows rely on the standard (`overrideWithStandard`, definition null) or have no definition.

**Diagnose:**

```sql
select a.uuid, a.headword, a.label, w.toh, g."termType", g.definition_rend, g.definition is not null as has_def
  from public.names n
  join public.authorities a on a.uuid = n.authority_uuid
  left join public.glossaries g on g.authority_uuid = a.uuid
  left join public.works w on w.uuid = g.work_uuid
 where n.content ilike 'aniyata'
 order by a.uuid, w.toh;
```

**Fix:**

- For (b): list every work that uses the authority, showing the definition where there is one and “standard / no definition” otherwise.
- For (a): when a search result shares a name with another authority, show the other one too, with a “possible duplicate authority” chip.

### 7. Tibetan spelling check (G-TIBHITS)

- **Check:** for each Bo-Ltn name, count the hits of `content_transformed` in the work's Tibetan source (`public.tibetan_works_folios`), with the same logic as **Find in Tibetan**. Run it on batch load, or with a **Check Tibetan spellings** action. It runs in the app only: the upload script does not read `tibetan_works_folios`.
- **0 hits:** add a name issue `{rule:'G-TIBHITS', severity:'blocking', message:'0 hits in the Degé eText: check the spelling'}`.
- **Override:** **Verified: keep** changes the severity to `warning` and records the reason in the message, so the decision is audited.
- **Expected false positives:**
  - the glossary gives a base form, but the text has an inflected or abbreviated one;
  - the name is attested only in another recension;
  - a syllable breaks across a folio boundary.

  Matching across tsek, shad and line breaks, and across folio boundaries, keeps these few.

## Suggested order

1. View v1.2 (items 4 and 13, G-NEWAUTH): small, and it removes the false blockers.
2. App: apostrophes (1), add/remove names (5), info count.
3. Script: person and place → probable (3), identical-definition default (2), blank-definition defaults (4).
4. Diagnose *aniyata* (6), then fix.
5. G-TIBHITS (7).
