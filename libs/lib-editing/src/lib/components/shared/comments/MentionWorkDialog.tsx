'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@eightyfourthousand/design-system';
import {
  commentMentionLabel,
  normalizeCommentMentionFolio,
  normalizeToh,
} from '@eightyfourthousand/data-access';
import { XIcon } from 'lucide-react';
import { useState } from 'react';
import {
  chosenToh,
  mentionDraft,
  type CommentMentionDraft,
} from './comment-mentions';
import { useEntitySearch } from './useEntitySearch';

type ChosenWork = { uuid: string; toh: string; title: string };
type ChosenPassage = { uuid: string; label: string };

const resultClass =
  'w-full text-left rounded-sm px-2 py-1 text-xs hover:bg-accent cursor-pointer';

/**
 * Picks a work by Toh or title, then optionally a folio or a passage of it,
 * and hands the mention to `onAdd`.
 */
export const MentionWorkDialog = ({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (mention: CommentMentionDraft) => void;
}) => {
  const [query, setQuery] = useState('');
  const [work, setWork] = useState<ChosenWork>();
  const [folio, setFolio] = useState('');
  const [passageQuery, setPassageQuery] = useState('');
  const [passage, setPassage] = useState<ChosenPassage>();

  // A Toh however it is typed searches as catalogued, which is how works
  // index it.
  const works = useEntitySearch(
    work ? '' : (normalizeToh(query) ?? query),
    'work',
  );
  const passages = useEntitySearch(
    work && !passage ? passageQuery : '',
    'passage',
    work?.uuid,
  );

  const folioValue = folio.trim()
    ? normalizeCommentMentionFolio(folio)
    : undefined;
  const folioInvalid = !!folio.trim() && !folioValue;

  // A work is mentioned by Toh, so one without any is not offered.
  const workOptions = works.results.flatMap((result) => {
    const toh = chosenToh(result.toh ?? '', query);
    return toh ? [{ uuid: result.uuid, toh, title: result.text }] : [];
  });

  const changeWork = () => {
    setWork(undefined);
    setFolio('');
    setPassageQuery('');
    setPassage(undefined);
  };

  const add = () => {
    if (!work || folioInvalid) return;
    onAdd(
      mentionDraft({
        workUuid: work.uuid,
        toh: work.toh,
        // The inputs keep these exclusive; a passage wins if both slip by.
        folio: passage ? undefined : folioValue,
        passageUuid: passage?.uuid,
        passageLabel: passage?.label,
      }),
    );
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        // Keys typed here are not the comment box's, nor the editor's.
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>Mention a work</DialogTitle>
          <DialogDescription>
            Choose a work by Toh or title, and optionally a folio or a passage
            of it.
          </DialogDescription>
        </DialogHeader>

        {work ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span>
                <span className="font-medium">
                  {commentMentionLabel({ toh: work.toh })}
                </span>
                {work.title && (
                  <span className="text-muted-foreground"> {work.title}</span>
                )}
              </span>
              <Button size="sm" variant="ghost" onClick={changeWork}>
                Change
              </Button>
            </div>

            <div className="flex flex-col gap-1">
              <Input
                aria-label="Folio"
                placeholder="F.111.b"
                value={folio}
                disabled={!!passage}
                aria-invalid={folioInvalid}
                aria-describedby={
                  folioInvalid ? 'mention-folio-error' : undefined
                }
                onChange={(e) => setFolio(e.target.value)}
              />
              {folioInvalid && (
                <span
                  id="mention-folio-error"
                  className="text-xs text-destructive"
                >
                  A folio looks like F.111.b, or F.12.a–F.13.b for a range.
                </span>
              )}
            </div>

            {passage ? (
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>Passage {passage.label}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Clear passage"
                  onClick={() => setPassage(undefined)}
                >
                  <XIcon />
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <Input
                  aria-label="Passage"
                  placeholder="Passage"
                  value={passageQuery}
                  disabled={!!folio.trim()}
                  onChange={(e) => setPassageQuery(e.target.value)}
                />
                {/* A folio and a passage are exclusive: typing a folio
                withdraws the passage results. */}
                {!folio.trim() &&
                  passages.results.map((result) => (
                    <button
                      key={result.uuid}
                      type="button"
                      className={resultClass}
                      onClick={() =>
                        setPassage({ uuid: result.uuid, label: result.label })
                      }
                    >
                      <span className="font-medium">{result.label}</span>{' '}
                      <span className="text-muted-foreground">
                        {result.text}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <Input
              aria-label="Toh or title"
              placeholder="Toh or title"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            {workOptions.map((option) => (
              <button
                key={option.uuid}
                type="button"
                className={resultClass}
                onClick={() => setWork(option)}
              >
                <span className="font-medium">
                  {commentMentionLabel({ toh: option.toh })}
                </span>{' '}
                <span className="text-muted-foreground">{option.title}</span>
              </button>
            ))}
            {!works.loading && query.trim() && !workOptions.length && (
              <span className="px-2 text-xs text-muted-foreground">
                No works found
              </span>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!work || folioInvalid} onClick={add}>
            Add mention
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
