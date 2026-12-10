'use client';

import { useMemo } from 'react';
import { wylieSearchTerm } from '../data/wylie-term';
import type { GlossaryMatch, GlossaryMatchLocation } from '../types';
import {
  findFoldedHighlightRanges,
  findHighlightRanges,
  highlightHTML,
} from './highlight';
import { renderRanges } from './render-ranges';

type NameLocation = Extract<GlossaryMatchLocation, { field: 'name' }>;

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  'Bo-Ltn': 'Wylie',
  'Sa-Ltn': 'Sanskrit',
};

/** What a match location is called in a result: its name's language, or the definition. */
export const glossaryLocationLabel = (location: GlossaryMatchLocation) => {
  if (location.field === 'definition') return 'Definition';
  if (location.language === 'en' && location.termType !== 'translationMain') {
    return 'Alternative English';
  }
  return LANGUAGE_LABELS[location.language] ?? location.language;
};

const isMainName = (location: GlossaryMatchLocation) =>
  location.field === 'name' && location.termType === 'translationMain';

/** Trailing tshegs, shads and spaces do not count, as for lib-tibetan's `finalShad: 'drop'`. */
const trimTibetan = (query: string) => query.replace(/[་-༒༔\s]+$/u, '');

export const GlossaryResult = ({
  match,
  query,
  useRegex,
}: {
  match: GlossaryMatch;
  query: string;
  useRegex?: boolean;
}) => {
  // A Tibetan-script query found the Wylie names through its Wylie.
  const nameQuery = wylieSearchTerm(query, useRegex) ?? query;
  const names = match.matches.filter(
    (location): location is NameLocation =>
      location.field === 'name' && !isMainName(location),
  );
  const definitionMatched = match.matches.some(
    (location) => location.field === 'definition',
  );
  const definition = match.entry.definition;

  const definitionHtml = useMemo(
    () =>
      definition && definitionMatched
        ? highlightHTML({
            content: '',
            html: definition,
            query: nameQuery,
            useRegex,
            fold: true,
          })
        : definition,
    [definition, definitionMatched, nameQuery, useRegex],
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="text-primary font-bold">
        {renderRanges(
          match.content,
          findFoldedHighlightRanges(match.content, query, useRegex),
        )}
      </div>
      {match.matches.length > 0 && (
        <div className="text-xs text-foreground/50">
          Matched in{' '}
          {Array.from(new Set(match.matches.map(glossaryLocationLabel))).join(
            ', ',
          )}
        </div>
      )}
      {names.map((name) => (
        <div key={name.glossaryUuid}>
          <span className="text-secondary mr-2">
            {glossaryLocationLabel(name)}
          </span>
          {renderRanges(
            name.content,
            findFoldedHighlightRanges(name.content, nameQuery, useRegex),
          )}
          {name.tibetan && (
            <span className="ml-2">
              {renderRanges(
                name.tibetan,
                useRegex
                  ? findHighlightRanges(name.tibetan, query, true)
                  : findHighlightRanges(name.tibetan, trimTibetan(query)),
              )}
            </span>
          )}
        </div>
      ))}
      {definitionHtml && (
        <div
          className="glossary-instance-definition"
          dangerouslySetInnerHTML={{ __html: definitionHtml }}
        />
      )}
    </div>
  );
};
