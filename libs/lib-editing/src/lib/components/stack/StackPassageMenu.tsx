'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PanelContentType } from '@eightyfourthousand/data-access';
import {
  isNumbered,
  type PassageMeta,
} from '@eightyfourthousand/lib-doc-model';
import {
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@eightyfourthousand/design-system';

import { ChangePassageType } from '../editor/extensions/Passage/ChangePassageType';
import { EditLabel } from '../editor/extensions/Passage/EditLabel';
import { EditorOptions } from '../editor/extensions/Passage/EditorOptions';
import { ShowAnnotations } from '../editor/extensions/Passage/ShowAnnotations';
import { typeChoicesFor } from '../shared/types';
import { PassageRemovalConfirm } from './PassageRemovalConfirm';
import { RenumberDialog } from './RenumberDialog';
import type { StackController } from './StackController';

/** The clicked label, and where it was. */
export type StackPassageMenuTarget = {
  uuid: string;
  rect: { top: number; left: number; width: number; height: number };
};

/**
 * The passage label menu, mounted once for the whole stack.
 *
 * `PassageMenuOverlay`'s counterpart, acting on the work and the spine rather
 * than on an editor. Editor options only; the reader's still live there.
 */
export const StackPassageMenu = ({
  controller,
  target,
  onClose,
}: {
  controller: StackController;
  target: StackPassageMenuTarget | null;
  onClose: () => void;
}) => {
  const [dialogType, setDialogType] = useState<string>();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // Counts openings, so a dialog's own state starts over each time.
  const [opened, setOpened] = useState(0);
  // Held apart from `target`, which choosing a dialog clears.
  const [subject, setSubject] = useState<PassageMeta | null>(null);

  const meta = target ? controller.getMeta(target.uuid) : null;

  // The captured rect goes stale on scroll, so close rather than drift.
  useEffect(() => {
    if (!target) return;
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [target, onClose]);

  const onMenuOpenChange = useCallback(
    (next: boolean) => {
      if (!next) onClose();
    },
    [onClose],
  );

  const rect = target?.rect;

  return (
    <>
      <DropdownMenu
        modal={false}
        open={!!target}
        onOpenChange={onMenuOpenChange}
      >
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            style={{
              position: 'fixed',
              left: rect?.left ?? 0,
              top: rect?.top ?? 0,
              width: rect?.width ?? 0,
              height: rect?.height ?? 0,
              pointerEvents: 'none',
            }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          alignOffset={48}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="w-64"
        >
          {meta && (
            <EditorOptions
              uuid={meta.uuid}
              contentType={meta.type as PanelContentType}
              canChangeType={typeChoicesFor(meta.type).length > 0}
              canRenumber={isNumbered(meta.label)}
              onSelection={(item) => {
                onClose();
                if (item === 'delete') {
                  void controller
                    .confirmRemoval([meta.uuid], { always: true })
                    .then((go) => go && controller.removePassage(meta.uuid));
                  return;
                }
                setSubject(meta);
                setDialogType(item);
                setOpened((count) => count + 1);
                setIsDialogOpen(true);
              }}
            />
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <PassageRemovalConfirm controller={controller} />
      {subject && (
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          {dialogType === 'label' && (
            <EditLabel
              key={opened}
              label={subject.label}
              onSave={(label) => controller.setLabel(subject.uuid, label)}
              close={() => setIsDialogOpen(false)}
            />
          )}
          {dialogType === 'renumber' && (
            <RenumberDialog
              key={opened}
              controller={controller}
              uuid={subject.uuid}
              label={subject.label}
              close={() => setIsDialogOpen(false)}
            />
          )}
          {dialogType === 'type' && (
            <ChangePassageType
              key={opened}
              label={subject.label}
              type={subject.type}
              choices={typeChoicesFor(subject.type)}
              onSave={(type) => controller.setType(subject.uuid, type)}
              close={() => setIsDialogOpen(false)}
            />
          )}
          {dialogType === 'attributes' && (
            <ShowAnnotations
              uuid={subject.uuid}
              label={subject.label}
              type={subject.type}
              json={controller.getPassageJSON(subject.uuid)}
            />
          )}
        </Dialog>
      )}
    </>
  );
};
