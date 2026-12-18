import type { ComparisonOption } from './comparison-set';
import { OptionText } from './OptionText';

/** An options cell shown read-only: every option, each with its label, text and note. */
export const OptionsList = ({ options }: { options: ComparisonOption[] }) => (
  <ul className="flex flex-col gap-2">
    {options.map((option) => (
      <li key={option.id} className="rounded-md border px-3 py-2">
        <OptionText option={option} />
      </li>
    ))}
  </ul>
);
