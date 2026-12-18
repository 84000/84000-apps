import { Button } from '@eightyfourthousand/design-system/core';
import type { ComparisonAction } from './comparison-set';
import { ScriptText } from './ScriptText';

/** Props for {@link ActionToggles}. */
export type ActionTogglesProps = {
  actions: ComparisonAction[];
  /** The picked action's id. */
  action?: string;
  onPick: (action: string | undefined) => void;
};

/** The set's actions on one item: one may be picked; picking it again clears it. */
export const ActionToggles = ({
  actions,
  action,
  onPick,
}: ActionTogglesProps) => (
  <div role="group" aria-label="Actions" className="flex flex-wrap gap-2">
    {actions.map(({ id, label }) => {
      const picked = action === id;
      return (
        <Button
          key={id}
          variant={picked ? 'default' : 'outline'}
          size="sm"
          aria-pressed={picked}
          onClick={() => onPick(picked ? undefined : id)}
        >
          <ScriptText text={label} />
        </Button>
      );
    })}
  </div>
);
