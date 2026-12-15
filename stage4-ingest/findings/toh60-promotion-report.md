# Toh 60 glossary: promotion report (2026-12-15)

Toh 60 (*The Meeting of Father and Son*), staging batch from `toh60-ready_for_ingest_v4.docx`, promoted to production by Jeff on 2026-12-15 with the Glossary Builder's **Promote** tab (batches of 50 entries through `applyWorkEdits`). Plan: `design/glossary-promotion-plan.md`.

## Verified in production (studio draft glossary snapshot, 2026-12-15 13:43 UTC)

| Check | Result |
|---|---|
| Entries | 866, each with exactly one `translationMain` |
| `glossaries` rows | 2,180: en 880, Bo-Ltn 923, Sa-Ltn 377 |
| Names under the entry's authority | all |
| Definitions shown | all 866 (`incompatibleWithStandard` 777, `overrideWithStandard` 89) |
| Cross-references | 6 glossary mentions, each resolving to the right root in this work: allusive words → allusive speech, goddess → apsaras, humanity → children of Manu, Kauṇḍinya → Ājñātakauṇḍinya, prophetic teaching → prophecy, stanza → verse |
| Distinct authorities | 846 (19 shared by more than one entry, e.g. the cross-reference rows and their targets, *caitya* / *stūpa*) |

**To confirm** (query in the chat of 2026-12-15): batch status `promoted`; 516 new authorities, each with exactly one classification; 2,180 edges; ~38 glossary comments.

## Not promoted

`place-55` *Jambū River* (rejected). Editor note: the only occurrences of “Jambū River” are inside “Jambū River gold”, which already links to that entry; more detail on the river could go into the *Jambū River gold* definition.

## Decisions that shaped the batch

- All 77 new authorities sharing a name with an existing one kept as new (Celso, 2026-12-11): `findings/toh60-new-authority-overlaps.md`.
- The 44 G-TIBHITS names resolved by Celso (2026-12-14/15) from `findings/toh60-tibhits-review.md` (spelling corrections, verified keeps, and five readings sent back to the translator).
- No legacy TEI fields written (xmlIds other than the authorities' `entity-N`, labels, `verified`).

## What it took (tooling)

- DEV-979 (classification on new authorities): infra #92, 84000-apps #923–925; `@eightyfourthousand/data-access@2026.12.10`.
- Glossary Builder: Next.js 16 + data-access (#20); lazy Tibetan source, spelling check on demand only (#21); promotion in batches of 50 (#22); **Promote** tab with totals, per-batch status, timeouts and resume (after #22). A single 866-op `applyWorkEdits` call stalled in the browser before its first request; batches of 50, as the studio's CLI importer uses, work.

## Next

1. Spot-check in the Studio: two or three entries, one cross-reference link (first glossary-to-glossary mentions in production), a commented entry.
2. Glossary-instance annotations in the passages (plan step 3).
3. Staging batch: keep frozen as the audit trail.
