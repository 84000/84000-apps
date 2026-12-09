# Proposing a definition

For each `empty-definition` finding: choose a candidate, fit it to this work,
keep what the translator wrote around "use standard", and write the definition.
The finding is mechanical; the proposal never is. Do not let a candidate stand
in for reading the contexts.

The written definition follows `translator-guidelines/V.H-glossaries`, read at
the start of the run.

## Choose

A finding's `candidates` are the definitions other works show for the same
authority, the most widely shown first. A definition shown by many works is not
better for that: it is usually one that was copied. Prefer a candidate that:

- describes the same referent in the same role. A personal or place name can
  share an authority across works while the entries describe different
  episodes; take the one that fits what the contexts show;
- is general enough for the Cumulative Glossary: its first sentence works as a
  brief definition on its own;
- is more informative over less, other things being equal.

Where several candidates are the same definition, present it once with the
Tohs that show it. Give each as it reads (`text`), not as stored (`definition`).

If the candidates disagree about the sense, say so and let the editor choose;
do not pick for them. If there is no candidate (`[]`), or no library was given
(`null`), there is nothing to copy.

## Fit it to this work

A definition copied from another work often carries that work's specifics.
Remove or rewrite:

- the role a person or place plays _in that text_ ("The main interlocutor of
  this sūtra", "A king who appears in chapter 3");
- "Also rendered here as…" or "Also translated here as…" about _that_
  translation's renderings;
- references to that work's notes, passages or folios, and links into it
  (`See also n.125`, an `<a>` to a passage, a `data-glossary-id` span).

Add what this work needs, from the contexts and nothing else: the role the
person has here, a narrower sense this text uses, this work's own alternative
rendering. Do not add a fact you cannot point to in a candidate or in this
work's text.

## Keep the translator's wording

A placeholder sometimes carries text-specific wording around the instruction:
"use standard + Also rendered here as 'bodhicitta.'", or "The main interlocutor
of this text. + use standard". That wording was meant to sit beside the
standard definition. Keep it, in the same position: before the copied text when
it came before "use standard", after it when it came after. The finding's
`ownDefinitionText` is the placeholder as plain text and `ownDefinition` as
stored. Leave out the words "use standard" itself.

If `ownDefinition` has comment marks
(`<span class="comment-mark" …>`), keep each one unchanged around the text it
covers (`reference/import-model/glossary.md`).

## Write the definition

- Plain paragraphs, `<p>…</p>`, one for each paragraph. Keep italic markup
  (`<em>`, `<i>`) for Sanskrit and Tibetan words as the candidate has it. Drop
  classes and everything under "Fit it to this work" that points into another work.
- Capitalize the first word and end with a period, even a fragment.
- Informative but concise: the first sentence alone is a brief definition, and
  the whole is no more than about 150 words.
- A personal name says who they are and their role; a place name says what it
  is and why it features.

The write sets the definition and `definitionRend` to
`incompatibleWithStandard`. The other settings combine with the standard
definition and would still show nothing.

## What the editor sees

For each gap: the entry, the hidden placeholder verbatim, the contexts and the
sense you read, each distinct candidate with its Tohs, the full proposed
definition, and what you changed from the source. Say "unchanged" when you took
a candidate as it stood.
