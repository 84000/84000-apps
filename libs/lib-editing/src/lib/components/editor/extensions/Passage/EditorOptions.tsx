'use client';

import { useCallback } from 'react';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@eightyfourthousand/design-system';
import {
  BracesIcon,
  CopyIcon,
  ListOrderedIcon,
  PencilIcon,
  ShapesIcon,
  Trash2Icon,
} from 'lucide-react';
import {
  PanelContentType,
  urlForPanelContent,
} from '@eightyfourthousand/data-access';

export const EditorOptions = ({
  uuid,
  contentType,
  canChangeType = false,
  canRenumber = false,
  onSelection,
}: {
  uuid: string;
  contentType: PanelContentType;
  /** Offer "Change type…", for a passage whose tab holds other types. */
  canChangeType?: boolean;
  /** Offer "Renumber from here", for a passage with a number. */
  canRenumber?: boolean;
  onSelection: (item: string) => void;
}) => {
  const copyLink = useCallback(() => {
    const link = urlForPanelContent({
      location: window.location,
      hash: uuid,
      contentType,
    });

    navigator.clipboard.writeText(link);
  }, [uuid, contentType]);

  return (
    <>
      <DropdownMenuItem onSelect={copyLink}>
        <CopyIcon className="text-primary" /> Copy Link
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onSelection('label')}>
        <PencilIcon className="text-Primary" /> Edit Label
      </DropdownMenuItem>
      {canRenumber && (
        <DropdownMenuItem onSelect={() => onSelection('renumber')}>
          <ListOrderedIcon className="text-primary" /> Renumber from here
        </DropdownMenuItem>
      )}
      {canChangeType && (
        <DropdownMenuItem onSelect={() => onSelection('type')}>
          <ShapesIcon className="text-primary" /> Change type…
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onSelection('attributes')}>
        <BracesIcon className="text-primary" /> View Attributes
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onSelect={() => onSelection('delete')}
        className="text-destructive"
      >
        <Trash2Icon className="text-destructive" /> Delete
      </DropdownMenuItem>
    </>
  );
};
