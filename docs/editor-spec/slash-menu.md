# Slash menu (ED-SLH)

### ED-SLH-01 Slash menu entries (D + J)

- Fixture: an empty paragraph at the end of `1.12` (press Enter once at its end).
- Do: type `/`.
- Screen: the menu lists Text, Passage, Heading 1, Heading 2, Heading 3,
  Mention, Bullet List, Numbered List and Quote, in that order. Typing more
  letters narrows the list (`/head` shows only the headings).
- Do: type `/` on a new empty paragraph in each of the Front, Endnotes and
  Abbreviations tabs.
- Screen: each entry that creates a passage appears only in the tab where that
  passage type lives. Passage starts a new passage of the type it was started
  from, so every tab offers it: Front for its summary, acknowledgment and
  introduction passages, Translation for its body passages, Endnotes for
  endnotes. Abbreviation appears only in the Abbreviations tab, after Heading 3,
  so Front, Translation and Endnotes list none. Text, Mention, the lists and
  Quote are not passage types and appear in every tab.
- Do: choose each entry in turn on a fresh empty paragraph, and Save.
- Stored: the same rows as the matching block or annotation item:
  - Heading 1–3, Quote: ED-BLK-01
  - Text: the new block is a `paragraph`
  - Bullet List, Numbered List: one `list` row with one `list-item` row, and
    no `paragraph` inside the item (the same shape as the seeded lists)
  - Passage: ED-STR-01
  - Mention: ED-ANN-03
  - Abbreviation (Abbreviations tab only): ED-ANN-07
- Known: open in the stack editor: choosing Text leaves the typed `/text` in the
  passage (DEV-855). A list made from the menu also stores a `paragraph` row
  inside its item (DEV-856).
- J: the menu opens next to the caret, Up/Down/Enter choose an entry, Escape
  closes it, and choosing one removes the typed `/…`.
