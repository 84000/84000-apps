import { TranslationLanguage } from '@eightyfourthousand/data-access';
import { cn } from '@eightyfourthousand/lib-utils';

/** A work's subtitle on its title page, set upright in every language. */
export const Subtitle = ({
  title,
  language,
}: {
  title: string;
  language: TranslationLanguage;
}) => (
  <div className={cn('py-1.5', language === 'bo' && 'font-tibetan')}>
    {title}
  </div>
);
