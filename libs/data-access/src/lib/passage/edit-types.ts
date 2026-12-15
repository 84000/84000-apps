/**
 * Remove a span of text from a passage. Offsets are in the stored content,
 * and `text` is exactly what they cover: an edit whose text is not there is
 * refused, which catches most cuts sent twice, though not all.
 */
export type DeleteTextEdit = {
  op: 'delete-text';
  passageUuid: string;
  start: number;
  end: number;
  text: string;
};

/**
 * Add an annotation. `end` defaults to `start`, giving a zero-length marker.
 * When `text` is given, it is exactly what the range covers in the stored
 * content: an edit whose text is not there is refused.
 */
export type AddAnnotationEdit = {
  op: 'add-annotation';
  passageUuid: string;
  kind: string;
  start: number;
  end?: number;
  text?: string;
  data?: Record<string, unknown>;
};

/** Remove an annotation by its uuid. */
export type RemoveAnnotationEdit = {
  op: 'remove-annotation';
  passageUuid: string;
  annotationUuid: string;
};

/** Insert a passage immediately before an existing one. */
export type InsertPassageEdit = {
  op: 'insert-passage';
  before: string;
  content: string;
  label?: string;
  type?: string;
};

export type PassageEdit =
  | DeleteTextEdit
  | AddAnnotationEdit
  | RemoveAnnotationEdit
  | InsertPassageEdit;
