import { render } from '@testing-library/react';
import {
  PassageLoader,
  type PassageMeta,
  type PassageSource,
} from '@eightyfourthousand/lib-doc-model';

import { PassageStackController } from './PassageStackController';
import { StaticPassageRow } from './StaticPassageRow';
import { createStackWorkDocument } from './stack-work';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const TEXT: Record<string, string> = {
  blank: '   ',
  labelled: '',
  text: 'Homage',
};

const source = (): PassageSource => ({
  name: 'test',
  loadPassages: async (_workUuid, uuids) =>
    uuids.map((uuid) => ({
      uuid,
      content: [
        {
          type: 'paragraph',
          content: TEXT[uuid] ? [{ type: 'text', text: TEXT[uuid] }] : [],
        },
      ],
    })),
});

const metas: PassageMeta[] = [
  {
    uuid: 'blank',
    label: '',
    type: 'translation',
    panel: 'main',
    tab: 'translation',
  },
  {
    uuid: 'labelled',
    label: '3.18',
    type: 'translation',
    panel: 'main',
    tab: 'translation',
  },
  {
    uuid: 'text',
    label: '',
    type: 'translation',
    panel: 'main',
    tab: 'translation',
  },
] as PassageMeta[];

const build = async (readOnly: boolean) => {
  const work = createStackWorkDocument({
    workUuid: 'work-1',
    loader: new PassageLoader({ sources: [source()], buffer: 0 }),
  });
  work.seedSpine(metas.map(({ uuid, label, type }) => ({ uuid, label, type })));
  const controller = new PassageStackController({ work, readOnly });
  controller.setVisibleRange({ start: 0, end: metas.length });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return controller;
};

const isMarked = (controller: PassageStackController, meta: PassageMeta) => {
  const { container } = render(
    <StaticPassageRow controller={controller} meta={meta} />,
  );
  return container
    .querySelector('[data-stack-passage]')
    ?.hasAttribute('data-blank-passage');
};

describe('StaticPassageRow blank passages', () => {
  it('marks an unlabelled passage with whitespace text in a reader', async () => {
    const controller = await build(true);
    expect(isMarked(controller, metas[0])).toBe(true);
  });

  it('does not mark a labelled passage or one with text', async () => {
    const controller = await build(true);
    expect(isMarked(controller, metas[1])).toBe(false);
    expect(isMarked(controller, metas[2])).toBe(false);
  });

  it('never marks a row in an editor', async () => {
    const controller = await build(false);
    expect(isMarked(controller, metas[0])).toBe(false);
  });
});
