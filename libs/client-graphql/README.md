# @eightyfourthousand/client-graphql

GraphQL client helpers and typed query functions for 84000 applications.

Use this package for shared GraphQL request helpers, typed query access, and response mappers used by the frontend apps.

## Operations and types

Each function in `src/lib/functions/` writes the operation it sends with
`graphql()` from `../generated`. A fragment used by more than one file is
written once, with its own `graphql()` call, and spread by name; codegen adds
its definition to every document that spreads it.

`npm run codegen:client-graphql` validates every operation against the API
schema in `apps/api-graphql/src/graphql/schema/` and writes `src/lib/generated/`:

- `graphql.ts`: each operation as a `TypedDocumentNode`, with its result and
  variables types (`<Name>Query`, `<Name>QueryVariables`, and so on)
- `gql.ts`: the `graphql()` function that returns them
- `schema.ts`: the schema's own types, for the few the package exports by name

`client.request(document, variables)` infers the result and checks the
variables from the document, so functions declare no response types of their
own. It sends the operation with `fetch` as a POST, with no cache and no
sharing between calls, and rejects when the response carries GraphQL errors
or an HTTP error status. Those rejections are `CombinedError`s from
`@urql/core`; word them with `graphQLErrorMessage`, `requestErrorMessage` or
`permissionDeniedOr` from `src/lib/graphql-client.ts`.

Run codegen after changing an operation, a fragment or the schema, and commit
the output exactly as written; it is excluded from Prettier. `nx lint
client-graphql` (and `nx lint api-graphql`) runs `codegen-check`, which fails
when the committed output is stale.

## Running unit tests

Run `nx test client-graphql` to execute the unit tests via [Jest](https://jestjs.io).
