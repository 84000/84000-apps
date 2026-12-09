type Format = (markdown: string) => Promise<string>;

let loading: Promise<Format> | undefined;

/** Loads Prettier on first use, so only an open markdown editor fetches it. */
const loadFormat = (): Promise<Format> => {
  loading ??= Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/markdown'),
  ]).then(
    ([prettier, markdown]) =>
      (text: string) =>
        // The repository's `.prettierrc`.
        prettier.format(text, {
          parser: 'markdown',
          plugins: [markdown],
          singleQuote: true,
        }),
    (error: unknown) => {
      // Try again next time, e.g. after a chunk failed to load.
      loading = undefined;
      throw error;
    },
  );
  return loading;
};

/** Formats markdown as the repository's Prettier does. */
export const formatMarkdown = async (markdown: string): Promise<string> =>
  (await loadFormat())(markdown);
