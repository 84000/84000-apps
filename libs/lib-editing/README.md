# @eightyfourthousand/lib-editing

Shared editing and reader components for 84000 translation workflows.

Use this package for the translation editor, reader UI, shared body-panel rendering, and related editing helpers.

## prosemirror-view stays on 1.42.x

`prosemirror-view` is capped at `>=1.42.3 <1.43.0`, here and in the root `overrides`. From 1.43 on, the library handles mouse selection and plain-text paste itself, so link clicks, glossary pastes and table triple clicks behave differently. 84000/84000-apps#882 holds that upgrade and its fixes. `Link.spec.ts` fails if the version moves past 1.42.

## Running unit tests

Run `nx test lib-editing` to execute the unit tests via [Jest](https://jestjs.io).
