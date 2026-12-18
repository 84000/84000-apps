import { Button, MutedText } from '@eightyfourthousand/design-system/core';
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
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2"
    >
      <SparklesIcon aria-hidden className="size-4 text-muted-foreground" />
      <span className="text-muted-foreground">Suggested</span>
      {suggested && (
        <span className="font-medium">
          <ScriptText text={suggested} />
        </span>
      )}
      <Button
        variant="outline"
        size="xs"
        className="ms-auto"
        disabled={!action && !option}
        onClick={onAccept}
      >
        Accept suggestion
      </Button>
      {suggestion.reason && (
        <MutedText className="w-full whitespace-pre-wrap ps-7">
          <ScriptText text={suggestion.reason} />
        </MutedText>
      )}
    </aside>
  );
};
