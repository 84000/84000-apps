# @eightyfourthousand/lib-editing

Shared editing and reader components for 84000 translation workflows.

Use this package for the translation editor, reader UI, shared body-panel rendering, and related editing helpers.

## prosemirror-view stays on 1.42.x

84000-apps caps `prosemirror-view` at `>=1.42.3 <1.43.0` in the root `overrides`. From 1.43 on, the library handles mouse selection and plain-text paste itself, which changes link clicks, glossary pastes and table triple clicks. 84000/84000-apps#882 holds that upgrade and its fixes. `Link.spec.ts` fails if the version moves past 1.42.

This package takes `prosemirror-view` through `@tiptap/pm`, so a consumer gets one copy, the one Tiptap resolves to. A consuming repo that mounts editable editors from this package must add the same cap to its own `overrides` until the upgrade lands. Otherwise, link clicks stop opening.
