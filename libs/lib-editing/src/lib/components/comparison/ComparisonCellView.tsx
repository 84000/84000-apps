import type { ItemDecision } from './comparison-decisions';
import {
  type ComparisonCell,
  type ComparisonColumn,
  isOptionsCell,
  isTextCell,
} from './comparison-set';
import { FolioCellContent } from './FolioCellContent';
import { InPlaceText } from './InPlaceText';
import { OptionChoices } from './OptionChoices';
import { ScriptText, type TextChanges } from './ScriptText';
import { TextCellContent } from './TextCellContent';
import type { CellText } from './use-folio-texts';

/** Props for {@link ComparisonCellView}. */
export type ComparisonCellViewProps = {
  column: ComparisonColumn;
  cell?: ComparisonCell;
  /** The cell's text, sent or loaded from a folio. */
  text?: CellText;
  /** Whether the set lists the column as editable. */
  editable: boolean;
  changes?: TextChanges;
  /** Groups an options cell's radios; unique in the view. */
  name: string;
  decision: ItemDecision;
  onDecide: (change: Partial<ItemDecision>) => void;
  /** Changes on each send; see `InPlaceText`. */
  sends?: number;
};

/**
 * One cell, under its label if it has one, as the user decides on it: options to choose between, or text,
 * editable in an editable column unless it was loaded from a folio.
 */
export const ComparisonCellView = ({
  column,
  cell,
  text,
  editable,
  changes,
  name,
  decision,
  onDecide,
  sends,
}: ComparisonCellViewProps) => {
  const heading = cell?.label && (
    <div className="text-xs font-semibold">
      <ScriptText text={cell.label} />
    </div>
  );
  if (isOptionsCell(cell)) {
    return (
      <>
        {heading}
        <OptionChoices
          options={cell.options}
          name={name}
          choice={decision}
          onChoose={({ option, none }) => onDecide({ option, none })}
          chosenText={
            editable
              ? (chosen, label) => (
                  <InPlaceText
                    sends={sends}
                    heading={label}
                    label={column.label}
                    original={chosen.text}
                    text={decision.optionEdits?.[chosen.id]}
                    onChange={(edited) => {
                      const optionEdits = { ...decision.optionEdits };
                      if (edited === undefined) delete optionEdits[chosen.id];
                      else optionEdits[chosen.id] = edited;
                      onDecide({ optionEdits });
                    }}
                  >
                    {(shown) => <ScriptText text={shown} />}
                  </InPlaceText>
                )
              : undefined
          }
        />
      </>
    );
  }
  if (!text) return heading || null;
  const content = (shown: string) => (
    <TextCellContent
      text={shown}
      marks={isTextCell(cell) ? cell.marks : undefined}
      changes={changes}
    />
  );
  if (editable && isTextCell(cell)) {
    return (
      <InPlaceText
        sends={sends}
        heading={heading}
        label={column.label}
        original={cell.text}
        text={decision.textEdits?.[column.id]}
        onChange={(edited) => {
          const textEdits = { ...decision.textEdits };
          if (edited === undefined) delete textEdits[column.id];
          else textEdits[column.id] = edited;
          onDecide({ textEdits });
        }}
      >
        {content}
      </InPlaceText>
    );
  }
  return (
    <>
      {heading}
      <FolioCellContent text={text}>{content}</FolioCellContent>
    </>
  );
};
