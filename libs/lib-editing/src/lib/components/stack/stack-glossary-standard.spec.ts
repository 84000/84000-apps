import type { GlossaryEntry } from '@eightyfourthousand/data-access';
import { PassageLoader } from '@eightyfourthousand/lib-doc-model';

import { PassageStackController } from './PassageStackController';
import type { GlossaryWork } from './glossary-work';
import { seeds, source } from './stack-controller.fixture';
import { createStackWorkDocument } from './stack-work';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const ENTRY = {
  uuid: 'p0',
  authorityUuid: 'a1',
  definition: '<p>own</p>',
  definitionRend: 'overrideWithStandard',
} as GlossaryEntry;

const glossaryController = () => {
  const all = seeds(2);
  const work = createStackWorkDocument({
    workUuid: 'work-1',
    loader: new PassageLoader({ sources: [source(all)], buffer: 0 }),
  });
  work.seedSpine(all.map((entry) => entry.meta));
  const glossary = {
    entries: new Map([['p0', ENTRY]]),
    standards: new Map<string, string | null>(),
  } as unknown as GlossaryWork;
  const controller = new PassageStackController({
    work,
    charCounts: all.map((entry) => [entry.meta.uuid, entry.charCount] as const),
    rows: 'glossary',
    glossary,
  });
  return { controller, glossary };
};

describe('glossary standard definitions', () => {
  it('are unknown until read, then drawn, and redraw the rows when they change', () => {
    const { controller } = glossaryController();
    const listener = jest.fn();
    controller.subscribe(listener);
    expect(controller.getGlossaryStandard('a1')).toBeUndefined();

    controller.setGlossaryStandard('a1', '<p>standard</p>');
    expect(controller.getGlossaryStandard('a1')).toBe('<p>standard</p>');
    expect(listener).toHaveBeenCalledTimes(1);

    controller.setGlossaryStandard('a1', '<p>standard</p>');
    expect(listener).toHaveBeenCalledTimes(1);

    controller.setGlossaryStandard('a1', null);
    expect(controller.getGlossaryStandard('a1')).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('record a missing standard as known, so it is not read again', () => {
    const { controller } = glossaryController();
    controller.setGlossaryStandard('a1', null);
    expect(controller.getGlossaryStandard('a1')).toBeNull();
  });

  it('hide the own text of an override row only once the standard is known', () => {
    const { controller } = glossaryController();
    expect(controller.hidesContent('p0')).toBe(false);
    controller.setGlossaryStandard('a1', '<p>standard</p>');
    expect(controller.hidesContent('p0')).toBe(true);
    expect(controller.hidesContent('p1')).toBe(false);
  });
});
