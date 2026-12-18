import { Button } from '@eightyfourthousand/design-system/core';
import { SparklesIcon } from 'lucide-react';
import type {
  ComparisonAction,
  ComparisonOption,
  ComparisonSuggestion,
} from './comparison-set';
import { ScriptText } from './ScriptText';

/** Props for {@link SuggestionNote}. */
export type SuggestionNoteProps = {
  suggestion: ComparisonSuggestion;
  actions: ComparisonAction[];
  /** The item's options, if it has an options cell. */
  options: ComparisonOption[];
  /** Takes the suggested action and option as the user's own. */
  onAccept: () => void;
};

/**
 * The agent's suggestion for an item, which the user may accept. Accepting is
 * disabled when the suggestion names neither an action nor an option.
 */
export const SuggestionNote = ({
  suggestion,
  actions,
  options,
  onAccept,
}: SuggestionNoteProps) => {
  const action = actions.find(({ id }) => id === suggestion.action);
  const option = options.find(({ id }) => id === suggestion.option);
  const suggested = [action?.label, option && (option.label || option.text)]
    .filter(Boolean)
    .join(' · ');
  return (
    <aside
      aria-label="Suggestion"
      className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2"
    >
      <SparklesIcon aria-hidden className="size-4 self-center text-darkgray" />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 self-center">
        <span className="text-darkgray">Suggested</span>
        {suggested && (
          <span className="font-medium">
            <ScriptText text={suggested} />
          </span>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="self-center max-sm:order-last max-sm:col-start-2 max-sm:justify-self-start"
        disabled={!action && !option}
        onClick={onAccept}
      >
        Accept suggestion
      </Button>
      {suggestion.reason && (
        <p className="col-span-2 col-start-2 whitespace-pre-wrap text-sm text-darkgray">
          <ScriptText text={suggestion.reason} />
        </p>
      )}
    </aside>
  );
};
