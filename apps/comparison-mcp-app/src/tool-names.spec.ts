import { COMPARISON_TOOL_NAMES as LIB_AGENT_NAMES } from '@eightyfourthousand/lib-agent';
import { COMPARISON_TOOL_NAMES } from './tool-names';

describe('COMPARISON_TOOL_NAMES', () => {
  it('mirrors the names lib-agent registers', () => {
    expect(COMPARISON_TOOL_NAMES).toEqual(LIB_AGENT_NAMES);
  });
});
