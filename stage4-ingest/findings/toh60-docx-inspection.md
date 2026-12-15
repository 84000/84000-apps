# Toh 60 Word document: inspection report

File: `Toh-60-Father-and-Son-for-markup-Aug-28-2026.docx`, inspected 2026-11-13. Target work: `works.uuid` `61a1fa1f-a426-4fca-82e8-4cb061e07e29`, xmlId `UT22084-042-001` (no passages yet).

Labels below (`1.212`, `n.77`, …) are the passage labels the ingest assigns.

---

## For the digital editor: errors and open questions

### A. Errors in the Word document

| # | Where | Problem | Ingest behaviour / suggested fix |
|---|---|---|---|
| A1 | Chapters 1, 2, 4–6, 9–26, Epilogue (24 headings) | Chapter heading lacks the **Heading2** paragraph style (only chapters 3, 7, 8 have it). The text uses the `Heading 2 Char` run style instead. | Detected anyway (by `Chapter N:` pattern and run style). Fix in the template for future files. |
| A2 | `26.269` | Malformed folio marker `[F.162.a.]` (extra period). | Ingested as F.162.a. Check the folio. |
| A3 | Acknowledgements `ac.3` | Placeholder text `[Sponsored by XXXXX]`. | Ingested as-is. Supply sponsor text or delete. |
| A4 | `23.46` | Prose paragraph (“The Blessed One understood… spoke the following stanzas to the Blessed One:”) is styled **Verse**. | Ingested as a one-line stanza. Restyle as prose. |
| A5 | `12.60` / `12.61` | Stanza boundaries wrong: `12.60` has 2 lines and `12.61` has 8, with a second opening “ inside it. Looks like one stanza split early and two stanzas merged. | Re-divide into 4-line stanzas. |
| A6 | `1.212` (8 lines), `18.25` (8), `20.10` (9, long lines), `10.38`, `14.44`, `14.45`, `23.55`, `23.56` (6), `7.20`, `19.13`, `20.36`, `20.42`, `21.20`, `23.65`, `23.66`, `23.69`, `23.70` (5), `5.19` (2) | Stanza is not 4 lines: possibly merged or split stanzas, or legitimately irregular. | Ingested as one stanza each. Confirm or re-divide. |
| A7 | `n.77`, `n.156` | Title misspelled: “Śīkṣāsamuccaya” (`n.77`) and “Sikṣāsamuccaya” (`n.156`). Elsewhere it is “Śikṣāsamuccaya”. | Ingested as-is. Correct the spelling. |
| A8 | `i.6` | “*Madhyamakāvatāra*, Toh 3862”: in the 84000 catalog Toh 3862 is *An Explanation of “Entering into the Middle Way”* (the autocommentary). The root verses are usually Toh 3861. | Not changed. Query translator. |
| A9 | Introduction `i.15`–`i.18` | Four-item list: only the first item carries `List Paragraph` style. | Ingested as list items by position. Check rendering. |
| A10 | Bibliography (for the bibliography skill) | Straight apostrophes: Denkarma entry (`chos 'gyur`), Lin (`Buddha's`), Strong (`Beginner's`). | Not ingested here. |
| A11 | Glossary (for the glossary skill) | Straight apostrophe in Wylie `sngon gyi mtha'i …`. The *texts* table has only empty rows. | Not ingested here. |
| A12 | Front matter | “Chinese Title” is an empty placeholder. | Not ingested (metadata). |

### B. Open questions (to be resolved by the digital editor)

| # | Question | Where | Current ingest behaviour |
|---|---|---|---|
| B1 | **`<break>`**: what should it become? The nearest existing convention is a `leading-space` point annotation on the following passage. | after the homage, before `1.2` | Held as a provisional `break` annotation. **Not loaded until decided.** |
| B2 | **`<Reference Toh N>`**: what should it become? Candidate: a work `mention` (`[{"type":"work"},{"href":"/translation/tohN.html"},{"uuid":…},{"toh":…}]`). Note the reference sits *after* text that already names the work. | `i.6` (Toh 3862), `i.7` (Toh 3887, 3872), `i.23` (Toh 340), `n.118` (Toh 343); plus 8 in glossary definitions (Toh 4087 + folio) | Held as provisional `reference`. **Not loaded until decided.** |
| B3 | `<q>…</q>` → `blockquote` span? | `i.5` | Provisional `quote`. Proposed `blockquote`. |
| B4 | Which account should own the ingest-review **comments** (`comments.user_uuid`), and which tags? Proposed tags: `ingest-review`, `italics`. | — | Comments are generated. Author not yet set. |
| B5 | Introduction parent: `UT22084-042-001-introduction` or `-introduction-1`? Published works use `-introduction-1` under the unnamed “Main Section”. | `i.*` | — |
| B6 | Should `passages.toh` be filled with `toh60`? It is null on the reference work. | all | — |
| B7 | **Italics needing review**: 29 doubtful cases (77 occurrences). Each is loaded as one review **comment** anchored on its first occurrence, listing the other occurrences. See the list below. | — | Best-guess tag applied, comment attached. |

### C. Italics flagged for review (loaded as comments)

| First occurrence | Text | Tagged as | Question | Occurrences |
|---|---|---|---|---|
| `i.7` | Sūtrasamuccaya | inline-title Sa-Ltn | title or name? | 2 |
| `i.7` | Madhyamakāloka | inline-title Sa-Ltn | title or name? | 1 |
| `i.7` | Bodhicaryāvatārapañjikā | inline-title Sa-Ltn | title or name? | 1 |
| `i.8` | Nidānakathā | span foreign Pi-Ltn | Pali title: inline-title? lang tag? | 1 |
| `i.23` | Divyāvadāna | inline-title Sa-Ltn | title or name? | 1 |
| `i.25` | Pitāputrasamāgamasūtra | inline-title Sa-Ltn | title or name? | 1 |
| `i.26` | Pusa jianshi hui; Fuzi heji jing | inline-title en | Chinese (pinyin) title: lang tag? | 1 each |
| `i.27` | Mahāvyutpatti | inline-title Sa-Ltn | title or name? | 3 |
| `12.56` | a / A | span foreign Sa-Ltn | the Sanskrit letter *a* (dhāraṇī gateway), or emphasis? | 41 (ch. 12, 21, `n.67`) |
| `17.3` | form | inline-title en | emphasis? | 1 |
| `20.45` | Peace | span distinct | emphasis (verse line-initial)? | 1 |
| `23.12` | Thus-Gone One | inline-title en | emphasis, not a title? | 2 |
| `23.27` | Ignorance | span distinct | emphasis? | 1 |
| `26.309` | Seeing suchness | inline-title en | emphasis, not a title? | 1 |
| `n.36` | abbhutadhamma | span foreign Pi-Ltn | Pali lang tag? | 1 |
| `n.52` | khrung khrung rkang | span foreign Bo-Ltn | Wylie? | 1 |
| `n.67` | in / un / non | span distinct | prefix emphasis? | 1 each |
| `n.77` | Śīkṣāsamuccaya | inline-title Sa-Ltn | (also A7: misspelling) | 1 |
| `n.88` | svaru yatha tatha te ’ṅga tatsvabhāvāḥ | span foreign Sa-Ltn | long Sanskrit phrase: OK? | 1 |
| `n.106` | chad pa | span foreign Bo-Ltn | Wylie? | 3 |
| `n.134` | element | span distinct | emphasis or gloss? | 1 |
| `n.139` | pas | span foreign Bo-Ltn | Wylie? | 1 |
| `n.156` | Sikṣāsamuccaya | inline-title Sa-Ltn | (also A7: misspelling) | 1 |
| `n.159`, `n.168` | vivartamāne khalu punar loke; evaṃ gandhādiṣu … | span foreign Sa-Ltn | long Sanskrit phrase: OK? | 1 each |
| `n.161` | khura | span foreign Pi-Ltn | Pali lang tag? | 1 |
| `n.175` | bo bas | span foreign Bo-Ltn | Wylie? | 1 |

---

## Scope: separate skills

1. **Passage ingest (this skill)**: Word body and endnotes → `passages` + `passage_annotations` (+ review `comments`).
2. **Glossary pass (separate)**: glossary tables → glossary entries, then glossary instances in the text.
3. **Bibliography (separate)**: Bibliography section → `bibliographies` table.

Passage ingest stops at the first of Bibliography / Glossary.

## Document layout (top to bottom)

| Part | How it appears in Word | Ingest treatment |
|---|---|---|
| Cover sheet (team, notes, categories, keywords) | 4 tables + unstyled paragraphs | skipped (metadata) |
| List of Titles / Additional Titles / Canonical Reference | Heading1 + content controls (`text-sa`, `translit`, `recdets` run styles) | captured as metadata, not passages |
| Summary, Acknowledgements, Introduction | Heading1, then unstyled paragraphs | `summary`, `acknowledgment`, `introduction` passages |
| The Translation | Heading1; two title lines; placeholder Heading2 “Main Section…”; chapters | title lines → body-title passage; placeholder skipped |
| Colophon | Heading2 inside The Translation | `colophon` section |
| Abbreviations | Heading1; `C⇥Choné` | `abbreviations` passages with `abbreviation` + `has-abbreviation` |
| Bibliography | Heading1 + Heading2 subsections | **bibliography skill** |
| Glossary | Heading1 + 4 tables (terms 278, people 550, places 71, texts empty) | **glossary skill** |
| Endnotes | `word/endnotes.xml`, 182 notes, all referenced | `endnotes` passages, in order of first reference |

## Glossary tables (input to the glossary skill)

Seven columns: Tibetan Wylie · Sanskrit · Skt Source · Chinese (optional) · Translation · Definition · Alternatives. The Translation and Wylie cells can hold comma-separated variants. Definitions carry named run styles, 8 `<Reference Toh 4087 …>` tags and some passage hyperlinks. There are 8 editor comments (Konchog Norbu, “Markup: …”) about matching.

## Structural signals

- Paragraph styles: `Verse` 1,488 (one stanza per paragraph, lines split by manual breaks), `Trailer` 27, `Heading1` 15, `Heading2` 8, `ListParagraph` 1. The rest are unstyled.
- Spacer paragraphs (a lone tab) after nearly every prose paragraph, and leading tabs: dropped and stripped.
- No tracked changes.

## Inline markup typed as text

| Marker | Count | Mapping |
|---|---|---|
| `[F.12.a]` | 333 + 1 malformed | `mention` (folio) → `folios.uuid` (Degé, vol 42) |
| `[B1]`–`[B15]` | 15 | `mention` (folio, subtype bampo, text `[B1]`) |
| `<break>` | 1 | open question B1 |
| `<q>…</q>` | 1 pair | `blockquote` (B3) |
| `<Reference Toh N [folio]>` | 5 in passages + 8 in glossary | open question B2 |

## Italics (direct formatting) → classified automatically

Classification uses form and context. IAST diacritics → Sanskrit. Wylie syllable patterns, or contexts such as “Reading … from”, “instead of” → Tibetan. Title-case phrases → English title. A capitalised word in parentheses after a title → original-language title. Lowercase English in the translation → emphasis. A text classified with confidence anywhere in the document is settled everywhere. Toh 60 results: Bo-Ltn 245, distinct 201, Sa-Ltn 67, inline-title en 55, inline-title Sa-Ltn 54, Pi-Ltn 3. Punctuation-only and whitespace italics are dropped.

Small caps “ce” → content becomes `ᴄᴇ` with a `span` small-caps annotation.

## Where passages ≠ Word paragraphs

- Marker-only and spacer paragraphs → no passage. Their milestones attach to the next passage.
- Each `Verse` paragraph → one stanza passage.
- Section headings → their own `…Header` passages.

---

## Glossary inspection (input to the glossary skill)

The glossary tables were parsed into **862 entries** (terms 266, people 543, places 53; the *texts* table is empty). Each entry was matched against existing `names` → `authorities` by its Tibetan and Sanskrit forms, then scored on Tibetan, Sanskrit, English translation and entity type. The full row-by-row list is in **`toh60_glossary_authority_review.csv`**, sorted with the rows needing a decision first, and an empty `editor_decision` column.

| Status | Rows | Meaning |
|---|---|---|
| **matched** | 258 | One clear authority. Tibetan, Sanskrit (if given), English and type all agree. |
| **probable** | 108 | A clear best candidate with partial evidence, or a tie resolved toward the authority used by ≥5× more works. Confirm. |
| **ambiguous** | 47 | Two or more authorities have identical evidence. Choose one. |
| **new** | 449 | No existing authority shares the Tibetan or Sanskrit. A new authority is needed (407 of these are the long lists of devaputras and bodhisattvas named only in this sūtra). |

### D. Glossary errors in the Word document

| # | Row | Problem | Suggested fix |
|---|---|---|---|
| D1 | `term-41` | Sanskrit **“dhāyana”**. The matched authority is *dhyāna* (bsam gtan, concentration). | Correct to *dhyāna*. |
| D2 | `term-257` | Sanskrit **“rūpa[dhatu]”**: bracketed and missing the macron. Authority headword is *rūpadhātu*. | Use *rūpadhātu* (or *rūpa*, if the form is meant). |
| D3 | `term-10`, `term-200`, and 17 people rows (`person-95`…`person-163`, `person-533`) | Invisible BOM characters (U+FEFF) in the Sanskrit/Translation cells. In 15 of the people rows the Sanskrit cell holds *only* the invisible character. | Stripped automatically. Clean up in the source file. |
| D4 | `term-45`, `person-318` | Multiple spaces inside Wylie (`mtshan  med`, `’dod chags    chad pa`). | Collapsed automatically. |
| D5 | `person-343` | Straight apostrophe in Wylie (`mtha'i`). | Converted to ’. |
| D6 | `place-5` | Trailing comma in Wylie (`lhun po, ri rab,`). | Ignored. |
| D7 | `place-55` (Jambū River) | **No Tibetan Wylie**, and no definition. | Supply. |
| D8 | `person-59` (Indraketu) | No definition. | Supply, or “Standard definition.” |
| D9 | `term-108` / `term-164` (Starlike), `person-242` / `person-418` (Pure in Mind), `place-38` / `place-39` (Sudarśana) | Same Tibetan + translation entered twice in one table. | Merge, or distinguish (different referents?). |
| D10 | `person-33/40/41/42` ↔ `place-17/18/19/20` | Paranirmitavaśavartin, Ābhāsvara, Śubhakṛtsna and Bṛhatphala each appear as both a person (the gods) and a place (the heaven). | Probably intended. Confirm that two authorities are wanted. |
| D11 | `term-12` | Definition reads “found **inThe Play in Full**” (missing space). | Add a space. |
| D12 | — | “Standard definition” without a final period in 2 rows (97 have it). | Normalise. |
| D13 | `term-12`, `term-23`–`term-29` | Definitions contain `<Reference Toh 4087 …>` tags. | See open question B2. |

### E. Glossary open questions (for the digital editor)

| # | Question |
|---|---|
| E1 | **Ambiguous rows (47)**: pick the authority. Many are homonymous people (several *Suprabuddha*, *Dharmaketu*, *Siddhārtha* …), where the choice is substantive. Others look like **duplicate authorities in the database** (e.g. two *saptaratna*, two *rākṣasa*, two *vijñāna*, three *kumuda*), which may be worth merging in the authority file. |
| E2 | **Type disagreements (30)**: the Word table type differs from the authority's classification, e.g. `term-251` *gsang ba’i bdag po* (Word: term; authority: person), `place-36` *rdo rje ’dzin* (Word: place; authority: person/term). Keep the authority's type, or is it a different entity? |
| E3 | **Sanskrit / Wylie variants not yet on the authority** (e.g. `term-37` *dran pa nyer gzhag*, `term-106` *mi ’jigs bzhi*): add them as new `names` on the existing authority? |
| E4 | **Translation**: is the first comma-separated rendering `translationMain` and the rest `translationAlternative`? |
| E5 | “Standard definition.” → store no work-specific definition (the authority's definition is used)? |
| E6 | `term-11` / `term-12` both *rin po che sna bdun* / *saptaratna* (seven precious treasures vs. seven royal treasures). The Word comment suggests linking them. Use `glossary_edges`? |
| E7 | The 8 “Markup:” comments on glossary rows (Konchog Norbu) are carried into the review sheet (`word_comment`). Should they also become database comments? |

### Notes for the authority file (not Word errors)

- A few names in the database contain soft hyphens (`pariṇāyaka­ratna`, `samanta­prāsādika`), which defeat exact matching. The next run strips them, which should promote `term-29` and `person-65` to matched.
- At least one database name has a straight apostrophe (`dge ba'i blo gros`).
