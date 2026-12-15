# v0 request: Glossary Builder changes from the Toh 60 editor review (2026-12-10)

Paste everything below the line into the v0 chat for the Glossary Builder (https://v0.app/chat/8yvgvsDhu9p). Background: `findings/glossary-editor-feedback-2026-12-10.md`.

---

Please make eight changes to the 84000 Glossary Builder. They come from the first full editor review of a batch (Toh 60).

**The existing rules still apply:**
- Write only to the `staging` schema; `public.*` stays read-only.
- Writes are guarded by `updated_at`.
- Editors use their own sessions. No service-role key.
- Wylie is case-sensitive and stored with `’` (U+2019).

Open a single PR. In its description, list each change by number.

## 1. Apostrophes in every name search

Today only the Tibetan Source tab handles a typed straight apostrophe. The authority search (“Search another authority”) and every other search over `public.names` or the staged names do not.

- Put one helper in `lib/text.ts` and use it in all of these searches, reusing the Tibetan Source tab's logic where it fits.
- If the query contains `'` or `’`, search for both forms: `.or('content.ilike.%<q with ’>%,content.ilike.%<q with \'>%')`.
- Do not only convert the query: `public.names` stores Wylie with either form.
- Apply this to every language. A straight apostrophe is never meaningful in English or Sanskrit either.

## 2. Definitions tab: identical vs near-identical definitions

**Normalisation.** Add `normalizeDefinition(html)` in `lib/text.ts` and use it for the similarity score and the word diff. It must:
1. strip tags and decode entities;
2. lowercase;
3. fold curly quotes to straight (`‘’` → `'`, `“”` → `"`);
4. collapse whitespace and trim;
5. strip punctuation at the end of the text (`. , ; : ! ?`, closing quotes and brackets, repeated).

The last step means a definition that differs from the standard only in its final punctuation counts as identical.

**When the normalised texts are equal** (similarity 1.000):
- show a callout: “Identical to the standard definition. Use the standard and remove this entry definition.”;
- make **Use standard (recommended)** the primary button. It sets `definition_rend = 'overrideWithStandard'`, `definition_source = 'standard'` and `definition_final = null`.

**When similarity is below 1.000** (even 0.99), keep the current behaviour: the editor confirms that the difference is intended. Do not recommend overriding.

Store `definition_similarity` as now.

## 3. Defaults for a blank definition

Update the definition defaults in `lib/review.ts`. They run automatically after an authority is accepted, and from **Apply suggested**. Change only the row for an empty Word definition (`definition_html` empty and `standard_marker = 'none'`):

| Table type | Authority has a standard definition | → rend / source / final |
|---|---|---|
| term or text | yes | `overrideWithStandard` / `standard` / null |
| term or text | no | `incompatibleWithStandard` / `none` / null |
| person or place | yes | `overrideWithStandard` / `standard` / null |
| person or place | no | leave null (the editor must write or copy a definition) |

All other rows of the defaults table stay as they are.

Also apply rule 2 here: if the entry's own definition is identical to the standard after normalisation, the default is `overrideWithStandard` / `standard` / null.

## 4. “No definition” is not allowed for people and places

People and places need at least a minimal definition to tell them apart from others with the same name (“Name of a bodhisattva.”, “Name of a city.”).

- On the Definitions tab and the Use standard tab, disable **No definition** (`definition_source = 'none'`) when `table_type` is `person` or `place`, with the tooltip “People and places need a short definition for disambiguation.”
- Never set `none` for them automatically.
- Terms and texts may still have no definition.

## 5. Add and remove names on an entry

There is currently no way to add or remove a name. Add both to the entry detail panel and to the Names tab. The RLS already allows insert and delete with `editor.edit`.

**Remove name** (a trash icon on each name):
- Ask for confirmation: “Remove Bo-Ltn ‘yan lag brgyad ldan’ from this entry?”
- Then delete the `staging.glossary_names` row, guarded with `.eq('updated_at', row.updated_at)`.
- Do not allow removing the entry's only `translationMain` name. The tooltip says: “Make another English name the main translation first.”
- Afterwards, append to the entry's `issues` `{rule:'E-NAMEREMOVED', severity:'warning', message:'Removed <language> “<content>” (editor)'}` with a guarded update, so the removal stays visible.

**Add name** (an **Add name** button opening a small form):

| Field | Values |
|---|---|
| language | Bo-Ltn, Sa-Ltn, zh, Pi-Ltn, en |
| content | for Bo-Ltn: `'` → `’`, collapse spaces, remove soft hyphens, never change case; for others: collapse spaces, remove soft hyphens |
| attestation | Bo-Ltn and zh/Pi-Ltn default `attestedSource`; Sa-Ltn default `sourceUnspecified`; selectable from the controlled list |
| term_type | English only: `translationAlternative` by default, or `translationMain` |

- Derive the other columns:
  - `source_column` from the language: Bo-Ltn → `wylie`, Sa-Ltn → `sanskrit`, zh / Pi-Ltn → `chinese`, en → `alternatives` (or `translation` for `translationMain`);
  - `position` = the highest `position` in that column + 1;
  - `gloss_mode = 'match'`, `verified = 'false'`, `name_status = 'pending'`;
  - `batch_uuid` and `entry_uuid` from the entry;
  - for Bo-Ltn, `content_transformed` from the same Wylie → Tibetan Unicode conversion that **Find in Tibetan** uses, or null if there is none.
- **Adding a `translationMain`:** first demote the current main to `translationAlternative` (a unique index allows only one main per entry).
- **Duplicates:** the unique constraint `(entry_uuid, language, content)` rejects them; show “This name is already on the entry.”
- **After the insert:** run name validation for the new row (the same algorithm as now), and run the Tibetan spelling check (change 7) for a Bo-Ltn name.

## 6. Authority details: show every work that uses the authority

In the details of a candidate card and of a “Search another authority” result, the list of works is sometimes empty even though the authority is used in published works. Example: searching *aniyata* finds the authority and its English names (“not necessarily destined”, “not assured”), but not its use in Toh 10 and Toh 12, which the Scholar's Room glossary search shows.

- **List every work:** list every `public.glossaries` row for that `authority_uuid` with `"termType" = 'translationMain'`, whatever its definition:
  - Toh, title and published status, with the reader link `https://84000.co/entity/glossary/{glossaries.uuid}`;
  - the entry definition where it is not null; otherwise “uses standard” (`overrideWithStandard`) or “no definition”.

  Do not filter on `definition is not null` for this list. That filter belongs only to the Use standard tab's “copy a definition” list.
- **Possible duplicates:** if another authority has a name with the same language and content as the result's matching name, show a chip “Possible duplicate authority”, with a link that opens that authority's details. This makes it visible when published works point to a different authority with the same name.

## 7. Tibetan spelling check (0 hits → blocker the editor can override)

**Find in Tibetan** catches typos well. Make it a check.

**Running the check:**
- On batch load, and from a **Check Tibetan spellings** button in the Names tab header.
- Load the work's Tibetan source from `public.tibetan_works_folios` once, as **Find in Tibetan** does, and search it in memory.
- For each Bo-Ltn name, count its hits, using the same matching as **Find in Tibetan**. Make it tolerant of tsek or shad and of line and folio breaks between syllables.
- Do the same after a Bo-Ltn name is added or its spelling is edited.

**Recording the result:**
- **On the name:** for 0 hits, append `{rule:'G-TIBHITS', severity:'blocking', message:'0 hits in the Degé eText: check the spelling.'}` to its `issues`, unless it already has a G-TIBHITS issue.
- **On the entry:** the blocker view reads blocking issues only from `glossary_entries.issues`, not from the names. So also append `{rule:'G-TIBHITS', severity:'blocking', message:'Bo-Ltn “<content>”: 0 hits in the Degé eText'}` to the entry's `issues`.
- **When a name has hits again** (for example after a corrected spelling), remove its G-TIBHITS issue from the name and the matching one from the entry.
- Use guarded updates, and write only when something changes.

**In the name detail:**
- show “0 hits in the Tibetan source”, with the Find in Tibetan button;
- add an action **Verified: keep** with a required reason. It changes both issues (on the name and on the entry) to `severity: 'warning'`, with the message “0 hits in the Degé eText; verified by editor: <reason>”.

In the Blockers tab, link G-TIBHITS to the Names tab.

## 8. Blocker count: new authorities are information, not blockers

An entry marked as a new authority keeps the row “approved_new entry has no authority yet”, because the authority is only created at promotion. For Toh 60 this made the header say 519 blockers when only 2 were real.

- The database view is being updated (v1.2) to give these rows their own rule, `G-NEWAUTH`. Until then they come as rule `G-AUTHORITY` with a message starting “approved_new entry has no authority yet”. Treat both forms as new-authority rows.
- **Leave them out** of the blocker count in the header, the per-rule counts and the batch list's open-blockers column.
- **Mark ready for promotion** is enabled when there are no blocker rows other than new-authority rows.
- **In the Blockers tab**, show them under a separate collapsed heading “Info: N new authorities (created at promotion)”, styled as info (blue), not as errors.

Two more changes in the v1.2 view; the app needs no change for them:
- rejected entries no longer appear in the view;
- a person or place with no definition gets a `G-NODEF` row.

## Checks before you finish

- The type check and the production build pass.
- No new writes outside `supabase.schema('staging')`.
- Every update and delete is guarded with `.eq('updated_at', …)`, with the existing “Changed by someone else; reloaded” toast.
- List in the PR description any place where you had to guess at the existing **Find in Tibetan** or Tibetan Source logic.
