import type { Extension, Node, NodeConfig } from '@tiptap/core';
import type { StarterKitOptions } from '@tiptap/starter-kit';

/**
 * Drops upstream's plain-text list paste, the only plugin its ordered list
 * adds, so pasted `1. x` lines stay text as they did before.
 */
export const withoutListPaste: Partial<NodeConfig> = {
  addProseMirrorPlugins: () => [],
};

/** `kit` with the named nodes extended by `overrides`, keeping their options. */
export const extendStarterKitNodes = (
  kit: Extension<StarterKitOptions>,
  overrides: Record<string, Partial<NodeConfig>>,
) =>
  kit.extend<StarterKitOptions>({
    addExtensions() {
      return (this.parent?.() ?? []).map((extension) => {
        const override = overrides[extension.name];
        return override ? (extension as Node).extend(override) : extension;
      });
    },
  });
