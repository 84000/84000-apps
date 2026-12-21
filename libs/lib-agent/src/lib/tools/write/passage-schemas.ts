import { z } from 'zod';

/** An edit to a stored passage, as apply-work-edits takes it. */
export const passageEditSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('delete-text'),
    passageUuid: z.string().describe('Passage to edit.'),
    start: z
      .number()
      .int()
      .nonnegative()
      .describe('Inclusive offset into the stored content.'),
    end: z
      .number()
      .int()
      .nonnegative()
      .describe('Exclusive offset into the stored content.'),
    text: z
      .string()
      .describe(
        'The exact text start–end covers in the stored content. The edit is refused if it is not there. That catches most cuts sent twice, not all, so re-read before resending.',
      ),
  }),
  z.object({
    op: z.literal('add-annotation'),
    passageUuid: z
      .string()
      .describe(
        'Passage to annotate: a stored passage uuid, or the key of an insert-passage earlier in this call.',
      ),
    kind: z
      .string()
      .describe(
        'Annotation kind, e.g. mention, glossary-instance, end-note-link, span, link, heading.',
      ),
    start: z
      .number()
      .int()
      .nonnegative()
      .describe('Offset into the stored content, before any edit is applied.'),
    end: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Exclusive end offset. Omit for a zero-length marker such as a folio mention.',
      ),
    text: z
      .string()
      .optional()
      .describe(
        'The exact text start–end covers in the stored content. The edit is refused if it is not there. Send it whenever offsets come from an earlier read, such as a snapshot.',
      ),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'Kind-specific attributes, e.g. { "entity": "<uuid>", "linkType": "folio", "linkToh": "toh772", "isSameWork": true } for a folio mention, whose label comes from its folio. linkToh is the folio\'s own toh, the catalogue entry it belongs to; it is not the toh view the marker shows in, which is the op\'s toh; a toh key inside data is not read. A bampo or volume marker is a folio mention on the folio it sits on, with "subtype": "bampo" or "volume" and its label as "text" (e.g. "[B1]", "[V26]").',
      ),
    toh: z
      .array(z.string())
      .optional()
      .describe(
        'The toh views the annotation shows in, e.g. ["toh772"], each one of the work\'s tohs as stored (toh772, not Toh 772); any other value refuses the call. Omit, or send [], for an annotation that shows in every view. This is not data.linkToh, the folio\'s own toh.',
      ),
  }),
  z.object({
    op: z.literal('remove-annotation'),
    passageUuid: z.string().describe('Passage the annotation belongs to.'),
    annotationUuid: z.string().describe('Annotation to remove.'),
  }),
  z.object({
    op: z.literal('insert-passage'),
    before: z
      .string()
      .describe(
        'Existing passage the new one goes before. It takes that passage sort; the save path opens the slot.',
      ),
    content: z.string().describe('Plain text content of the new passage.'),
    label: z
      .string()
      .optional()
      .describe('Passage label. Omit for an unlabelled passage.'),
    type: z
      .string()
      .optional()
      .describe('Passage type. Defaults to the type of the anchor passage.'),
    key: z
      .string()
      .min(1)
      .optional()
      .describe(
        'A name you choose for the new passage, unique in the call and not a uuid, e.g. "new-head". An add-annotation in the same call names it as its passageUuid, so the passage is inserted and filled in one all-or-nothing write. Only add-annotation can name a key; the dry run lists the passage by its key, since its uuid is fixed only when it is written.',
      ),
  }),
]);

/** An annotation of a whole passage, as an import writes it. */
export const importAnnotationSchema = z.object({
  uuid: z
    .string()
    .optional()
    .describe(
      'Existing annotation uuid. Omit on a first import: one is derived from the passage, kind, range and data, so a re-run updates the same row. Send the stored uuid when rewriting a passage so the row is updated rather than replaced.',
    ),
  kind: z
    .string()
    .describe(
      'Annotation kind. From a document mapping: blockquote, paragraph, indent, line-group, line, span, link, heading. When rewriting a passage that already has annotations, also mention, glossary-instance, end-note-link, inline-title, mantra, trailer, leading-space — the whole set must be sent back or the absent ones are deleted.',
    ),
  start: z
    .number()
    .int()
    .describe('Inclusive character offset within the passage content.'),
  end: z
    .number()
    .int()
    .describe('Exclusive character offset within the passage content.'),
  data: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Kind-specific attributes, e.g. { "textStyle": "emphasis" } for span, { "href": "..." } for link, { "level": 2, "class": "section-title" } for heading.',
    ),
});

/** A title by slot, as an import writes it. */
export const importTitleSchema = z.object({
  content: z.string().describe('Title text.'),
  type: z
    .string()
    .describe('Title type: mainTitle, longTitle, subtitle, or otherTitle.'),
  language: z
    .string()
    .optional()
    .describe('BCP-style language code, e.g. bo, Bo-Ltn, en, Sa-Ltn, zh.'),
  uuid: z.string().optional().describe('Optional; generated when omitted.'),
});

/** A whole passage as an import writes it. */
export const importPassageSchema = z.object({
  label: z
    .string()
    .describe('Passage label, e.g. "s.", "i.", "1", "1.1", or "".'),
  type: z
    .string()
    .describe(
      'Passage type, e.g. summaryHeader, summary, translationHeader, translation, colophon.',
    ),
  content: z.string().describe('Plain text passage content.'),
  sort: z
    .number()
    .int()
    .optional()
    .describe('Optional; assigned in source order when omitted.'),
  uuid: z
    .string()
    .optional()
    .describe(
      'Optional; when omitted, derived from the work and xmlId, so re-running the same import updates the passages an earlier run saved.',
    ),
  xmlId: z
    .string()
    .optional()
    .describe(
      'Optional; leave unset. Defaults to docx-<sort>, which also keys the derived passage uuid.',
    ),
});
