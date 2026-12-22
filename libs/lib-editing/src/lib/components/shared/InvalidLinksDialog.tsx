'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@eightyfourthousand/design-system';
import type { InvalidLink } from '@eightyfourthousand/data-access';
import { parseToh } from '@eightyfourthousand/lib-utils';

const TARGET_LABELS: Record<string, string> = {
  work: 'Work',
  passage: 'Passage',
  folio: 'Folio',
  glossary: 'Glossary entry',
  bibliography: 'Bibliography entry',
};

/** What the link points at, as an editor would name it. */
export const missingTargetLabel = ({ target, reason }: InvalidLink): string => {
  if (target.href) return target.href;
  if (reason === 'no-target') return 'No target';
  const kind = TARGET_LABELS[target.linkType ?? ''] ?? 'Unknown target';
  const toh = target.toh ? ` in ${parseToh(target.toh)}` : '';
  const marked = reason === 'marked-not-found' ? ' (marked not found)' : '';
  return `${kind}${toh}${marked}`;
};

/** One work's invalid links, each linking to its passage in the editor. */
export const InvalidLinksDialog = ({
  work,
  links,
  onClose,
}: {
  work: { title: string; toh: string } | null;
  links: InvalidLink[];
  onClose: () => void;
}) => (
  <Dialog open={!!work} onOpenChange={(open) => !open && onClose()}>
    {work && (
      <DialogContent className="w-full max-w-readable max-h-[85vh] flex flex-col gap-3">
        <DialogHeader>
          <DialogTitle className="text-primary">
            Invalid links in {work.toh || work.title}
          </DialogTitle>
          <DialogDescription>{work.title}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Passage</TableHead>
                <TableHead>Link text</TableHead>
                <TableHead>Missing target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((link) => (
                <TableRow key={link.annotationUuid}>
                  <TableCell>
                    <a
                      href={`/entity/passage/${link.passageUuid}`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {link.passageLabel || 'Unlabelled passage'}
                    </a>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {link.linkText || '—'}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div>{missingTargetLabel(link)}</div>
                    {link.target.uuid && !link.target.href && (
                      <div className="text-muted-foreground text-xs font-mono break-all">
                        {link.target.uuid}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    )}
  </Dialog>
);
