# Slash menu (ED-SLH)

### ED-SLH-01 Slash menu entries (D + J)

- Fixture: an empty paragraph at the end of `1.12` (press Enter once at its end).
- Do: type `/`.
- Screen: the menu lists Text, Passage, Appendix, Colophon, Homage, Prelude,
  Prologue, Translation, Heading 1, Heading 2, Heading 3, Mention, Bullet List,
  Numbered List and Quote, in that order. Typing more
  letters narrows the list (`/head` shows only the headings).
- Do: type `/` on a new empty paragraph in each of the Front, Endnotes and
  Abbreviations tabs.
- Screen: every tab lists the same entries in the same order. There is no
  separate Abbreviation entry: Passage makes the tab's own kind of passage.
  Front and Translation also list one entry per body type they hold, after
  Passage: Acknowledgment, Introduction and Summary in Front; Appendix,
  Colophon, Homage, Prelude, Prologue and Translation in Translation. Endnotes
  and Abbreviations list only Passage.
- Do: in the Endnotes tab, on a new empty paragraph at the end of `n.9`, choose
  Passage, type "A new note." and Save.
- Screen: a new note appears straight after `n.9`, with the caret in it, and
  `n.9` keeps no empty paragraph.
- Stored: a new `endnotes` passage labelled `n.10`, between `n.9` and the old
  `n.10` by `sort`, holding only "A new note."; the old `n.10` is now `n.11`.
  Nothing links to the new note yet.
- Do: in the Abbreviations tab, on a new empty paragraph at the end of the
  first entry, choose Passage, type "Z" and Save.
- Screen: a new entry appears straight after it, with the placeholders "A" and
  "Abbreviation" and the "A" selected, so typing replaces it.
- Stored: a new `abbreviations` passage after the first entry by `sort`, whose
  `abbreviation` row covers "Z" and `has-abbreviation` row covers
  "Abbreviation".
- In Front and Translation, Passage splits the passage at the cursor, as
  ED-STR-01 describes.
- Do: choose each entry in turn on a fresh empty paragraph, and Save.
- Stored: the same rows as the matching block or annotation item:
  - Heading 1–3, Quote: ED-BLK-01
  - Text: the new block is a `paragraph`
  - Bullet List, Numbered List: one `list` row with one `list-item` row, and
    no `paragraph` inside the item (the same shape as the seeded lists)
  - Passage: ED-STR-01
  - A typed entry such as Colophon: as Passage, and the new passage has that
    type. At the end of `1.12` it is labelled `1.13`, as Passage would label
    it, and the old `1.13` becomes `1.14`.
  - Mention: ED-ANN-03
- Known: open in the stack editor: choosing Text leaves the typed `/text` in the
  passage (DEV-855). A list made from the menu also stores a `paragraph` row
  inside its item (DEV-856).
- J: the menu opens next to the caret, Up/Down/Enter choose an entry, Escape
  closes it, and choosing one removes the typed `/…`.
