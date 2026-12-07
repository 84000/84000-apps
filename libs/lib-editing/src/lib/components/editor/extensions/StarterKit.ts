import { OrderedList } from '@tiptap/extension-list';
import {
  StarterKitOptions,
  StarterKit as TiptapStarterKit,
} from '@tiptap/starter-kit';
import {
  BLOCKQUOTE_STYLE,
  CODE_STYLE,
  OL_STYLE,
} from '@eightyfourthousand/design-system';

export const STARTER_KIT_CONFIG: Partial<StarterKitOptions> = {
  document: false,
  heading: false,
  paragraph: false,
  italic: false,
  link: false,
  underline: false,
  bold: false,
  bulletList: false,
  listItem: false,
  code: {
    HTMLAttributes: {
      class: CODE_STYLE,
    },
  },
  orderedList: {
    HTMLAttributes: {
      class: OL_STYLE,
    },
  },
  blockquote: {
    HTMLAttributes: {
      class: BLOCKQUOTE_STYLE,
    },
  },
};

// Without upstream's plain-text list paste: the list exporter keeps neither
// `type` nor `start`, so a pasted `iv. x` would reload as 1.
const TranslationOrderedList = OrderedList.extend({
  addProseMirrorPlugins: () => [],
});

const TranslationStarterKit = TiptapStarterKit.extend<StarterKitOptions>({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) =>
      extension.name === TranslationOrderedList.name
        ? TranslationOrderedList.configure(this.options.orderedList || {})
        : extension,
    );
  },
});

export const StarterKit = TranslationStarterKit.configure(STARTER_KIT_CONFIG);

export default StarterKit;
