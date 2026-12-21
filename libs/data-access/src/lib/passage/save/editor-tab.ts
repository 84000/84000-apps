import { panelAndTabForContentType } from '../../panel-url';
import type { PanelContentType } from '../../types';
import type { PassageAnchor } from './types';

/** The editor tab a passage of this type is shown in. */
export const editorTabOf = (type: string) =>
  panelAndTabForContentType(type as PanelContentType).tab;

/** The passage an anchor places a passage next to. */
export const anchorUuid = (anchor: PassageAnchor) =>
  'after' in anchor ? anchor.after : anchor.before;
