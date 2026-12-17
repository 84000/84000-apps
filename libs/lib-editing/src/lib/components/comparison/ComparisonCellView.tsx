import type { ItemDecision } from './comparison-decisions';
import {
  type ComparisonCell,
  type ComparisonColumn,
  isOptionsCell,
  isTextCell,
} from './comparison-set';
import { CellTextEditor } from './CellTextEditor';
import { EditableTextCell } from './EditableTextCell';
import { FolioCellContent } from './FolioCellContent';
import { OptionChoices } from './OptionChoices';
import type { TextChanges } from './ScriptText';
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
};

/**
 * One cell, as the user decides on it: options to choose between, or text,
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
}: ComparisonCellViewProps) => {
  if (isOptionsCell(cell)) {
    const chosen = cell.options.find(({ id }) => id === decision.option);
    return (
      <>
        <OptionChoices
          options={cell.options}
          name={name}
          choice={decision}
          onChoose={({ option, none }) => onDecide({ option, none })}
        />
        {editable && chosen && (
          <CellTextEditor
            label={column.label}
            original={chosen.text}
            text={decision.optionEdits?.[chosen.id]}
            onChange={(edited) => {
              const optionEdits = { ...decision.optionEdits };
              if (edited === undefined) delete optionEdits[chosen.id];
              else optionEdits[chosen.id] = edited;
              onDecide({ optionEdits });
            }}
          />
        )}
      </>
    );
  }
  if (!text) return null;
  const content = (loaded: string) => (
    <TextCellContent
      text={loaded}
      marks={isTextCell(cell) ? cell.marks : undefined}
      changes={changes}
    />
  );
  if (editable && isTextCell(cell)) {
    return (
      <EditableTextCell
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
        {content(cell.text)}
      </EditableTextCell>
    );
  }
  return <FolioCellContent text={text}>{content}</FolioCellContent>;
};
