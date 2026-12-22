import {
  Imprint,
  markReconstructedTitle,
  Titles,
  TranslationLanguage,
} from '@eightyfourthousand/data-access';
import { Fragment } from 'react';
import { LongTitle } from './LongTitle';
import { Subtitle } from './Subtitle';

const DOT = `·` as const;

const TITLE_PAGE_LANGUAGES: TranslationLanguage[] = [
  'bo',
  'Bo-Ltn',
  'en',
  'Sa-Ltn',
];

export const TitleDetails = ({
  imprint,
  titles,
}: {
  imprint: Imprint;
  /** The work's titles, which say which Sanskrit ones are reconstructed. */
  titles?: Titles;
}) => {
  const { mainTitles, longTitles, subtitles, toh } = imprint;

  const translators =
    imprint?.tibetanTranslators
      ?.split(',')
      ?.map((t) => t.trim())
      .filter((t) => !!t) || [];

  return (
    <div className="pb-4 mx-auto max-2-2xl items-center text-center text-xs font-serif text-foreground/75">
      {TITLE_PAGE_LANGUAGES.map((language) => {
        const shown = (text?: string) =>
          language === 'Sa-Ltn' && text
            ? markReconstructedTitle(text, titles)
            : text;
        const title = shown(longTitles?.[language] || mainTitles?.[language]);
        const subtitle = shown(subtitles?.[language]);
        return (
          <Fragment key={language}>
            {title && <LongTitle title={title} language={language} />}
            {subtitle && <Subtitle title={subtitle} language={language} />}
          </Fragment>
        );
      })}
      {toh && <div className="pt-8">{`${DOT} ${toh} ${DOT}`}</div>}
      {imprint.sourceDescription && <div>{imprint.sourceDescription}</div>}
      {translators.length > 0 && (
        <>
          <div className="pb-1 pt-5 text-xs uppercase">
            Translated into Tibetan by
          </div>

          <div className="mx-auto flex flex-wrap justify-center gap-x-2">
            <span>{DOT}</span>
            {translators.map((translator, idx) => (
              <div key={`translator-wrapper-${idx}`} className="flex gap-x-2">
                <span key={`${translator}-${idx}`}>{translator}</span>
                <span key={`dot-${idx}`}>{DOT}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
