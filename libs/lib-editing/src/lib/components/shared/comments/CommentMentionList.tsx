'use client';

import { Badge } from '@eightyfourthousand/design-system';
import { XIcon } from 'lucide-react';

/**
 * A comment's mentions as labels (`Toh 3887, F.111.b`), each removable when
 * `onRemove` is given. Renders nothing when there are none.
 */
export const CommentMentionList = ({
  mentions,
  label = 'Mentions',
  onRemove,
}: {
  mentions: readonly { label: string }[];
  /** The list's accessible name. */
  label?: string;
  onRemove?: (index: number) => void;
}) =>
  mentions.length === 0 ? null : (
    <ul aria-label={label} className="flex flex-wrap gap-1 mt-1">
      {mentions.map((mention, index) => (
        <li key={`${index}:${mention.label}`}>
          <Badge
            variant="secondary"
            className="gap-0.5 px-1.5 py-0 text-[10px] font-medium"
          >
            {mention.label}
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove mention ${mention.label}`}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(index);
                }}
              >
                <XIcon className="size-2.5" />
              </button>
            )}
          </Badge>
        </li>
      ))}
    </ul>
  );
