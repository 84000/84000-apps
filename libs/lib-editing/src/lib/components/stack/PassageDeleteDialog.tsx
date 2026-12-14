'use client';

import type { ReactNode } from 'react';
import type {
  PassageLinkReference,
  PassageReferences,
} from '@eightyfourthousand/data-access';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@eightyfourthousand/design-system';
import { parseToh } from '@eightyfourthousand/lib-utils';
import { Trash2Icon } from 'lucide-react';

/** What is known of a delete's references: read, or failed. */
export type PassageReferencesState =
  | { status: 'read'; references: PassageReferences }
  | { status: 'failed'; error: string };

/** How many items a group lists before it only counts the rest. */
const LISTED = 10;

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const Group = ({
  heading,
  count,
  note,
  children,
}: {
  heading: string;
  count: number;
  note: string;
  children?: ReactNode;
}) => (
  <section className="flex flex-col gap-1">
    <h3 className="text-sm font-medium">
      {heading} ({count})
    </h3>
    <p className="text-muted-foreground text-sm">{note}</p>
    {children}
  </section>
);

/** A capped list, with the rest counted. */
const Items = <T,>({
  items,
  render,
}: {
  items: T[];
  render: (item: T) => ReactNode;
}) => (
  <ul className="flex flex-col gap-0.5 text-sm">
    {items.slice(0, LISTED).map(render)}
    {items.length > LISTED && (
      <li className="text-muted-foreground">
        and {items.length - LISTED} more
      </li>
    )}
  </ul>
);

/** A link to the passage holding a reference, opened beside the editor. */
const HolderLink = ({ link }: { link: PassageLinkReference }) => (
  <li key={link.annotationUuid} className="flex items-center gap-2">
    <a
      href={`/entity/passage/${link.passageUuid}`}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-2"
    >
      {link.otherWork && link.workToh ? `${parseToh(link.workToh)} · ` : ''}
      {link.passageLabel || 'Unlabelled passage'}
    </a>
    {link.otherWork && <Badge variant="outline">Other work</Badge>}
  </li>
);

const ReferenceGroups = ({
  references,
  it,
}: {
  references: PassageReferences;
  it: string;
}) => {
  const endNotes = references.links.filter(
    (link) => link.kind === 'end-note-link',
  );
  const links = references.links.filter(
    (link) => link.kind !== 'end-note-link',
  );
  // A comment mentioning two of the passages is one comment.
  const mentioning = new Set(
    references.commentMentions.map((mention) => mention.commentUuid),
  ).size;
  const otherWorks = new Set(
    links.filter((link) => link.otherWork).map((link) => link.workUuid),
  ).size;
  return (
    <>
      {endNotes.length > 0 && (
        <Group
          heading="Endnote links"
          count={endNotes.length}
          note={`Deleted with ${it}.`}
        >
          <Items
            items={endNotes}
            render={(link) => (
              <HolderLink key={link.annotationUuid} link={link} />
            )}
          />
        </Group>
      )}
      {links.length > 0 && (
        <Group
          heading="Links and mentions"
          count={links.length}
          note={`Left pointing at nothing${otherWorks ? `, ${plural(otherWorks, 'other work')} included` : ''}.`}
        >
          <Items
            items={links}
            render={(link) => (
              <HolderLink key={link.annotationUuid} link={link} />
            )}
          />
        </Group>
      )}
      {mentioning > 0 && (
        <Group
          heading="Comment mentions"
          count={mentioning}
          note="Comments that mention it are left pointing at nothing."
        />
      )}
      {references.alignments.length > 0 && (
        <Group
          heading="Tibetan alignment"
          count={references.alignments.length}
          note="Left without a passage, listed under Broken references."
        >
          <Items
            items={references.alignments}
            render={(alignment) => (
              <li key={alignment.uuid}>
                {[
                  alignment.toh && `Toh ${alignment.toh}`,
                  alignment.startFolio &&
                    `F.${alignment.startFolio}${alignment.endFolio && alignment.endFolio !== alignment.startFolio ? `–${alignment.endFolio}` : ''}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            )}
          />
        </Group>
      )}
      {references.comments.length > 0 && (
        <Group
          heading="Comment threads"
          count={references.comments.length}
          note="They lose their place in the text and no longer show beside it."
        />
      )}
    </>
  );
};

/**
 * Asks before passages are deleted, listing what points at them: what the
 * delete removes, what it leaves pointing at nothing, and what blocks it.
 */
export const PassageDeleteDialog = ({
  open,
  title,
  count,
  state,
  onDelete,
  onClose,
}: {
  open: boolean;
  title: string;
  /** How many passages are deleted. */
  count: number;
  state: PassageReferencesState;
  onDelete: () => void;
  onClose: () => void;
}) => {
  const it = count === 1 ? 'it' : 'them';
  const blockers =
    state.status === 'read' ? state.references.folioAnnotations.length : 0;
  const empty =
    state.status === 'read' &&
    Object.values(state.references).every((list) => list.length === 0);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-readable">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            This can’t be undone once saved.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
          {state.status === 'failed' && (
            <p className="text-sm" role="alert">
              Couldn’t check what points at {it}, so {it} can’t be deleted yet.
              Close this and try again. {state.error}
            </p>
          )}
          {blockers > 0 && (
            <p className="text-destructive text-sm" role="alert">
              {plural(blockers, 'folio annotation')} of the Tibetan source point
              at {it}, so {it} can’t be deleted. They have to be moved or
              removed first.
            </p>
          )}
          {empty && (
            <p className="text-muted-foreground text-sm">
              Nothing else points at {it}.
            </p>
          )}
          {state.status === 'read' && (
            <ReferenceGroups references={state.references} it={it} />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={state.status === 'failed' || blockers > 0}
            onClick={onDelete}
          >
            <Trash2Icon /> Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
