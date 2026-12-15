# Toh-variant works: pre-ingest and ingest specification (v1, 2026-12-14)

A **Toh-variant work** is one `works` row catalogued under two or more Toh numbers, because the same text appears more than once in the Degé (e.g. **Toh 772 / Toh 907**: vol. 96, rgyud, and vol. 101, gzungs). One translation covers all the variants. Decided by Celso, 2026-12-14. Worked example: `input/Toh772,907.docx`, ingested to the **local** stack only.

The passages are taken to be identical across the variants. Where they are not, the translator explains the difference in a note or a Word comment, and the digital editors integrate it **after** the ingest. So `passages.toh` stays **null** (B6), and the ingest adds nothing beyond the three points below. **These are the only Toh-variant rules**; everything else follows the ordinary template mapping (`schema/template-mapping.md`) and rule catalogue (`rules/formatting-rules.md`).

A work is treated as a Toh-variant work when its *Canonical Reference* lists more than one Toh, or when the target `works.toh` holds more than one.

## Variant order and letters

The variants are ordered by Toh number, ascending (Toh 772 before Toh 907), which is also the order of `works.toh` (`toh772,toh907`). The first variant takes the letter **x**, the second **y**, a third **z**. The same order is used for the Toh list, the source descriptions and the folio markers.

## 1. Toh numbers (Canonical Reference)

**In the document:** under the Heading 1 **Canonical Reference** (below the List of Titles and Additional Titles), one paragraph listing every Toh, comma-separated, in the form

> Toh 772, Toh 907

**Pre-ingest:**

| Situation | Rule | Class |
|---|---|---|
| The list is in another form (`Toh 772/907`, `Toh 772 and 907`, `Toh 772; Toh 907`, one Toh per paragraph, out of order, …) | **F-TOHLIST**: rewritten as `Toh 772, Toh 907` (tracked change) | fix |
| The Tohs are not all merged on a single work in the **live** (production) database: production `works.toh` for the target work does not hold exactly the listed Tohs (e.g. Toh 907 is still a separate `works` row, or the target lacks one of them, or holds a Toh the document does not list) | **S-TOHVAR** | **critical** (blocks ingest) |
| None of the listed Tohs belongs to the target work | **S-TOH** (existing) | critical |

The check reads production read-only (`works.toh`, e.g. Studio `resolve-toh` or SQL); it is made even when the ingest targets the local stack, because the local seed copies production. The report's *Front matter* section shows the document's list beside `works.toh`, local and production.

## 2. Source descriptions (Canonical Reference)

**In the document:** one source description per variant, each in its **own paragraph**, in variant order, below the Toh list:

> Degé Kangyur, vol. 96 (rgyud, wa), folios 105.b–111.b
> Degé Kangyur, vol. 101 (gzungs, e), folios 233.a–239.a

Expected form of each: `Degé Kangyur, vol. N (section, letter), folios A–B` (`Degé Tengyur` for Tengyur works; en dash between the folios).

**Pre-ingest:**

| Situation | Rule | Class |
|---|---|---|
| Two or more descriptions run together in one paragraph | **F-SRCDESC**: split into one paragraph per description (tracked paragraph break), applied automatically | fix |
| A variant has no description, a description does not have the expected form, or its volume and folio range do not match that Toh's work-level `folio_annotations` row | **C-SRCDESC**: one comment on the Canonical Reference naming the Toh and the problem | flag (non-blocking) |

Each description is matched to its Toh by its volume and folio range against the work-level `folio_annotations` rows (`annotation_type` = `work`, one row per Toh, `toh` without the prefix: `772`, `907`); when that does not decide, by order.

**Ingest:** each description is written to `folio_annotations.source_description` on **its own Toh's** work-level row (`work_uuid` = the work, `annotation_type` = `work`, `toh` = `772` / `907`), replacing the old value. A variant whose description was flagged under C-SRCDESC and not fixed keeps its current value; the ingest QA report lists it.

## 3. Folio markers

**Standard form:** the variant letter follows the `F`:

| Variant | Marker | Example (Toh 772 / 907) |
|---|---|---|
| 1st (x) | `[Fx.n.a]` | `[Fx.106.a]` (Toh 772, vol. 96) |
| 2nd (y) | `[Fy.n.a]` | `[Fy.236.a]` (Toh 907, vol. 101) |
| 3rd (z) | `[Fz.n.a]` | |

A single-Toh work keeps the plain `[F.n.a]`.

**Pre-ingest:**

| Situation | Rule | Class |
|---|---|---|
| A folio marker in a variant work not in the standard form: plain `[F.106.a]`, `[FX.106.a]`, `[F772.106.a]`, `[F.772.106.a]`, `[Toh 772 F.106.a]`, … The variant is taken from the Toh or letter given in the marker, or else from the folio number: the marker belongs to the variant whose folio range (from its source description and `folio_annotations` row) contains it | **F-FOLIOVAR**: rewritten in the standard form (tracked change) | fix |
| A marker that cannot be assigned to a variant (no letter or Toh, and its folio number lies in no variant's range or in more than one) | **C-MARKUP** (existing): the ingest cannot resolve its folio | critical |
| The translation body has markers for **only some** of the variants (e.g. only `[Fx…]` for Toh 772) | **C-FOLIOVAR**: one comment on the **first folio marker** at the top of the translation body: “Folio markers are given for Toh 772 only. Add the folio markers for Toh 907 as `[Fy.n.a]`. This is best done in the editor after the ingest, but may also be done in this document before it.” | flag (non-blocking): the work is **approved for ingest** |

The report's *Checks* run the folio continuity and range checks **per variant** (each letter against its own Toh's range).

**Ingest (N-FOLIO, translation body only, as for single-Toh works):** `[Fx.n.a]` → folio `mention` point whose `toh` is the variant's Toh and whose `uuid` is the `folios` row in **that variant's** volume:

```
[Fx.106.a] → [{"toh":"toh772","type":"folio","uuid":<vol. 96, F.106.a>,"same_work":true}]
[Fy.236.a] → [{"toh":"toh907","type":"folio","uuid":<vol. 101, F.236.a>,"same_work":true}]
```

The marker text is removed from the passage as for `[F.n.a]`.

## Running the pre-ingest

`run_preingest.sh <docx> toh772,toh907 <work-xmlId> <workdir> <docx-skill-scripts> <version> work_meta.json`, where `toh772,toh907` is production `works.toh` (`resolve-toh` / `get-translation`) and `work_meta.json` holds each Toh's work-level folio range, read from production (`get-translation-folios` per Toh):

```
{"folios": {"toh772": {"volume": 96, "start": "105.b", "end": "111.b"},
            "toh907": {"volume": 101, "start": "233.a", "end": "239.a"}}}
```

First run: `run/toh772-907_v1/` (`findings/toh772-907_inspection_v1.md`).

## Observed in production (Toh 772 / 907, 2026-12-14)

The published TEI-migrated version of this work shows the shapes the ingest should produce:

- folio `mention`s carry the variant's Toh (`toh` = `["toh772"]`, `linkToh` `toh772`) and the folio in its volume; their **text is the plain marker** `[F.105.b]` / `[F.233.a]`, without the variant letter;
- glossary instances carry both Tohs (`["toh772","toh907"]`); other annotations none;
- a translation without chapter headings is chapter 1: passages `1.1`, `1.2` …, body title labelled `1.` (the converter now does the same).

## Ingest (`scripts/ingest_sql.py`, decided 2026-12-15)

- **Folio mentions:** `[Fx.105.b]` → `mention` `[{"toh":"toh772","type":"folio","uuid":<vol. 96 F.105.b>,"same_work":true}]` with `passage_annotations.toh` = `toh772`; `[Fy.233.a]` → `toh907`, folio in vol. 101. The reader shows `[F.105.b]` (generated from the mention, not stored in the passage text) and only in the view of that Toh. Folios are looked up per Toh, each in its own work-level `folio_annotations` range. A bampo takes the Toh of the folio it sits on.
- **Only folio mentions** carry a Toh. Passages (`passages.toh` null) and all other annotations are shared by every variant, or finalised by the digital editor after the ingest.
- **Source descriptions:** one UPDATE per Toh, on that Toh's work-level row only (`toh` = `772`, `907`); a description the pre-ingest could not assign is not written.
- Before writing, the ingest checks again that the target work has a work-level row for every listed Toh.

## Bampo markers (decided 2026-12-14)

`[B n]` markers are left as they are, with no variant letter. Toh-variant works are short texts, so they seldom have bampos; in the one precedent, Toh 145 / 847, the bampo markers fall at the same places in both versions and need no distinction.

## Open point (to settle on the Toh 772 / 907 run)

Folio markers in the introduction or notes that cite one variant (`F.106.a` in prose) stay as text (N-FOLIO); confirm that no variant letter is expected there.
