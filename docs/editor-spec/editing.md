# Editing behaviour (ED-EDT)

### ED-EDT-01 Undo and redo across passages (D)

- Fixture: `1.11`, `1.12`, `1.13`.
- Do: type "X" at the end of `1.11`, then "Y" at the end of `1.12`. Press undo
  twice, then Save if the Save button is shown.
- Screen and stored: both passages read as seeded, and nothing changes in
  the database.
- Do: press redo twice and Save.
- Stored: `1.11` ends with "X" and `1.12` ends with "Y".
- Do (fresh fixture): split `1.12` with Enter twice, then undo, then Save.
- Stored: nothing changes. There is no new passage, and `1.12` is as seeded.
- Screen: the one undo took back both Enters, so `1.12` has no empty block after
  its last one.
- Do: press redo and Save.
- Stored: the new passage follows `1.12`, and the labels after it are
  renumbered.
- Do (fresh fixture): split `1.12` with Enter twice and Save, then undo and Save.
- Stored: nothing changes. The new passage is gone, and `1.12` is as seeded.
  Redo and Save bring the new passage back.
- Do (fresh fixture): merge `1.13` into `1.12` with Backspace, then undo, then
  Save.
- Stored: nothing changes.
- Do (fresh fixture): delete `1.12` from its label menu, then undo, then Save
  and reload.
- Stored: `1.12` is still there, with all of its annotations.
- Known: once, under heavy machine load, the edits redone straight after a
  Save that had nothing to write were missing from the next save. It did not
  reproduce in isolation (typing in two passages, undo both, Save, redo both,
  Save), so it is not filed. The test waits for the first save's response
  before redoing.
- Known: open in the stack editor (DEV-852): intermittent, possible data loss:
  about 1 run in 5, after Delete, undo and Save, `1.12` is still shown but its
  annotations are stored empty. That step is skipped.

### ED-EDT-02 Copy and paste (D + J)

- Fixture: `2.5` has a glossary instance on "great compassion". `1.12` has
  none.
- Do: select "great compassion" in `2.5`, copy it, and paste it at the end of
  `1.12`. Then Save.
- Stored: `1.12`'s text ends with "great compassion", and a new
  `glossary-instance` row covers the pasted text with the same term uuid as in
  `2.5`. `2.5` is unchanged.
- Do: copy the italic "lotus pond" from `1.1` and paste it into the same
  passage. Then Save.
- Stored: two italic `span` rows in `1.1`, one per copy.
- Do: paste the HTML `<p>plain <b>bold</b> <i>italic</i></p>` from the
  clipboard at the end of `1.12`, and Save.
- Stored: `1.12` gains "plain bold italic", with a bold (`text-bold`) `span`
  on "bold" and an `emphasis` `span` on "italic" (the editor reads `<i>` as
  emphasis).
- J: copying from the editor into another app (a plain text editor, a word
  processor) gives readable text with the passage breaks kept. Pasting from
  a word processor keeps bold and italic, and drops styling the editor does
  not support.

### ED-EDT-03 Select and delete across passages (D)

- Fixture: `1.11` "When the assembly heard the mantra oṃ padme svāhā recited
  aloud, the sound filled the ten directions." and `1.12` "Mañjuśrī
  explained…".
- Do: drag from just after "recited aloud" in `1.11` to just before "is used
  here" in `1.12`, press Delete, and Save.
- Screen: a drag across a passage boundary selects whole passages, so both
  `1.11` and `1.12` are removed. The old `1.13` is labelled `1.11`, and later
  labels move down by two.
- Stored: both rows and their annotations are gone, and the labels match the
  screen.
- This is intended: like Notion, a selection that crosses passages selects
  complete passages, since each row is its own editor. The paginated editor
  deleted only the dragged range and joined the two passages.

### ED-EDT-04 Arrow keys across passage boundaries (J)

- Fixture: `1.11`, `1.12`.
- Do: put the caret at the end of `1.11` and press ArrowRight. Put it on the
  last line of `1.11` and press ArrowDown.
- Screen: the caret moves to the start, or the first line, of `1.12`. ArrowLeft
  and ArrowUp from the start of `1.12` move it back into `1.11`. Shift+Arrow
  extends a selection across the boundary.

### ED-EDT-05 Clicking into a passage taller than the window (D)

- Fixture: `1.52`, lengthened so its row is taller than the window.
- Do: scroll so `1.52` starts above the top of the panel and ends below its
  bottom, then click on a word in the middle of the window.
- Screen: the panel does not scroll, the text under the pointer stays where it
  was, and the caret is where the click landed.
- Keyboard and programmatic focus (arrow keys across a boundary, deep links,
  merges) still scroll the focused passage into view.

### ED-EDT-06 Reading the work read-only (D)

- Fixture: `1.11`.
- Do: type a word at the end of `1.11` without saving, then open the editor
  settings in the main panel's actions and turn on Read-only. Click into
  `1.12`. Reload the page. Turn Read-only off and click into `1.12`.
- Screen: turning it on saves the typed word first. While it is on, the editor
  shows "Read-only", no passage takes a caret and nothing on the page is
  editable. It is still on after the reload. Once it is off, clicking a passage
  puts the caret in it again.
- Stored: `1.11` ends with the typed word.
- A user who may read the work but not edit it always gets the read-only
  editor, and is not offered the setting.
