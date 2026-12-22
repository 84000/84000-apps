# Passage structure (ED-STR)

Creating, merging, relabelling and deleting passages. Labels are what the user
sees. `sort` is what orders passages in the database.

### ED-STR-01 New passage from the slash menu (D)

- Fixture: `1.12` (sort 1012), followed by `1.13` (sort 1013).
- Do: put the caret at the end of `1.12`, press Enter, type `/`, choose
  Passage, type "A new passage.", and Save.
- Screen: a new passage labelled `1.13` follows `1.12`. The old `1.13` and every
  later passage in chapter 1 move up by one (old `1.140` becomes `1.141`).
  Chapter 2 labels are unchanged.
- Stored: one new `translation` passage with that text, whose `sort` is
  between `1.12`'s and the old `1.13`'s. The stored labels in chapter 1 match the
  screen, and no two passages share a `sort`.

### ED-STR-02 New passage with Enter twice (D)

- Fixture: `1.2` is a line group with 7 annotations: a leading space, the line
  group, 4 lines, and the end-note link to `n.3`.
- Do: put the caret at the end of `1.2`, press Enter twice, type "After the
  verse.", and Save.
- Screen: a new passage labelled `1.3` follows `1.2`, and the later labels move
  up by one.
- Stored: `1.2` still has all 7 of its annotation rows, with the same uuids.
  The new passage has its own new block annotation and none of `1.2`'s uuids.
- Known: a split used to move the original's annotations onto the new
  passage (fixed). This item guards against that. Open in the stack editor
  (DEV-842): the text typed after the two Enters lands in a new line of `1.2`'s line
  group, and no passage is stored.

### ED-STR-03 Merge with Backspace (D)

- Fixture: `1.20` ends with the end-note link to `n.6` and has a glossary
  instance on "great compassion". `1.21` follows it.
- Do: put the caret at the very start of `1.21`, press Backspace, and Save.
- Screen: one passage labelled `1.20` holds both texts. The old `1.22` is now
  labelled `1.21`, and later chapter 1 labels move down by one. The view stays
  on the merged passage.
- Stored: the old `1.21` row is gone. `1.20`'s content is its own text followed
  by the old `1.21`'s. `1.20` keeps its glossary instance and its end-note link,
  and the old `1.21`'s annotations now sit on `1.20`, shifted by `1.20`'s old
  length. The stored labels match the screen, and chapter 2 is unchanged.
- Known: the old row used to stay on screen and the view to leave `1.20`, both
  intermittently. Both came from how the test placed the caret, not from the
  editor: on macOS, Home scrolled the page to the top, and a Backspace sent
  before the editor read the new caret did not merge (fixed).

### ED-STR-04 Passage label menu (D + J)

- Fixture: `1.12`.
- Do: open the menu on `1.12`'s label.
- Screen: it offers Copy Link, Edit Label, Renumber from here, Change
  type…, View Attributes and Delete. Renumber from here is covered by
  ED-STR-08, and Change type… by ED-TYP-06.
- Do: choose Copy Link.
- Screen: the clipboard holds a URL that opens the editor scrolled to `1.12`.
- Do: choose Edit Label, enter `1.12a`, and Save.
- Stored: the passage's `label` is `1.12a`.
- Do (fresh fixture): choose View Attributes.
- Screen: a dialog shows the passage's uuid, label and type `translation`.
- Do (fresh fixture): choose Delete, confirm, Save, and reload.
- Screen: `1.12` is gone, the old `1.13` is labelled `1.12`, and **the deleted
  passage does not come back after the reload**.
- Stored: no passage row with `1.12`'s uuid, and none of its annotations
  remain.
- Known: deleted passages used to come back after a reload (fixed). This item
  guards against that. An edited label used to be lost because no Save button
  appeared (fixed).

### ED-STR-05 Labels renumber (D)

- Do: any of ED-STR-01, 02, 03 or 04 (Delete).
- Screen and stored: the labels of the section's numbered passages are the
  contiguous sequence `1.1`, `1.2`, … in `sort` order, with no gap and no
  repeat. The stored `sort` values keep the order the user sees. Editing one
  passage never rewrites another passage's `sort`.
- Known: a save used to rewrite `sort` from the loaded page's index,
  reordering passages (fixed).

### ED-STR-06 Endnote labels across Toh variants (D)

- Fixture: `n.5` has one row per Toh with the same label and sort.
- Do: any change that renumbers the endnotes (ED-ANN-05 inserts a note before
  it), and Save.
- Stored: both `n.5` rows get the same new label (`n.6`) and keep sharing one
  `sort`. Under each Toh, the Endnotes tab shows the note with that label.

### ED-STR-07 Move passages by dragging (D)

- Fixture: `1.22`, `1.23`, `1.24` in chapter 1; `2.141` with child passages
  `2.141.1` and `2.141.2`.
- Do: hover `1.22`, drag its Move passage handle over the lower half of
  `1.24`, release, and Save. The upper half of a row drops before it.
- Screen: the order is `1.23`, `1.24`, then the moved passage, relabelled
  `1.22`, `1.23`, `1.24`. Save is offered until saved; Undo puts the order and
  labels back.
- Stored: the same three passages, in the new order with those labels and no
  shared `sort`; their content, type and Toh are unchanged. A failed save
  moves nothing.
- Do (keyboard): focus the handle, press Space, move with the arrow keys
  (each step passes one passage and the children under it), and press Space
  to drop or Escape to cancel.
- Children: moving `2.141` above `2.138` takes its children with it, labelled
  `2.138.1` and `2.138.2`. An endnote moves with its per-Toh variants, which
  keep one label and one `sort`.
- Refused: a drop in another tab, or in another section of the same tab (a
  summary passage amid the introduction), does nothing. Passages chosen at
  different levels, a passage whose children may run past what has loaded,
  or one split from its saved children by a passage not yet saved, do not
  lift, and a message says why. The bibliography and glossary have no
  handle; their rows are moved from their own menus.
- Server: a save that moves a passage without its stored children or per-Toh
  variants is refused, and one anchored on a passage deleted elsewhere is a
  conflict that offers a reload.

### ED-STR-08 Renumber from here (D)

- Fixture: chapter 1 with labels missing, such as `1.12` followed by `1.14`,
  and another gap further on.
- Do: open the menu on `1.14`'s label and choose Renumber from here.
- Screen: a dialog says which labels change and how many passages, counting
  those not loaded yet. Cancel changes nothing.
- Do: choose Renumber.
- Screen: the passage is `1.13`, and the rest of chapter 1 follows on with no
  gaps. Child passages follow their parent and per-Toh variants keep sharing a
  number. Other chapters and tabs are unchanged. Save is offered.
- Stored: nothing until Save, then the labels shown.
- Do: Undo, before or after the Save. The old labels come back, gaps
  included; after a Save, saving again stores them.
- Where the numbering is already right, the dialog says so and offers nothing
  to confirm. A passage without a numbered label has no such menu item.
- Server: refused as a conflict, writing nothing, if one of the passages was
  relabelled or deleted elsewhere since it was loaded.
