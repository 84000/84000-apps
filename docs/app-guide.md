# App & Library Guide

## Apps

### web-main — 84000 Studio

The internal application for translation management. Authenticated via Supabase Auth (Google, Apple, email). Features a dashboard, user library (saved passages, glossaries, bibliographies), and the editor. The reader lives in `web-reader`.

- **Route groups**: `(auth)` for login/callback, `(DashboardLayout)` for the authenticated experience
- **Parallel routes**: `/translations/editor/[slug]` uses `@left`, `@main`, `@right` slots for side-by-side panels
- **Providers**: `InterfaceContextProvider` > `SessionProvider` > `GraphQLAuthProvider` (see `layout.tsx`)
- **API routes**: `/api/feedback` and `/api/mcp`

### api-mcp — Public MCP API

A minimal Next.js app exposing the 84000 library as a Model Context Protocol (MCP) endpoint. Public, anonymous, read-only — no UI.

- **Single route**: `/v1` (`GET`/`POST`/`DELETE`), built with `createMcpHandler` + `createReadTools` from `@eightyfourthousand/lib-agent`, backed by an anonymous Supabase client. Exposes read-only tools over translations, glossary, bibliographies, imprints, and tables of contents.

### web-reader — Local Reader

A local stand-in for the public reader (`public-reading-room`), built against the working tree so reader changes can be tested before the libs are released. Anonymous and read-only; unpublished works 404. Not deployed.

- **Routes**: `/translation` (index) and `/translation/[slug]` with `@left`, `@main`, `@right` slots, mirroring the public reader's URLs
- **Port**: 3002 (`npx nx dev web-reader`)

### web-editor — Translation Editor

Standalone TipTap-based rich text editor for working on translations. Builds on `lib-editing`.

### api-graphql — GraphQL API

Next.js API route wrapping Apollo Server. Schema is modular — one folder per domain entity under `src/graphql/schema/`. Handles both cookie and Bearer token authentication.

### web-docs — Documentation Site

Nextra-powered documentation. Content lives in `src/content/` as MDX files. Currently covers database schemas and digital publication workflows.

### node-scripts — Migration Scripts

CLI scripts for one-time data migrations (endnote processing, glossary instance migration, passage reference updates). Not deployed — run locally.

## Libraries

| Library            | Alias                                | Purpose                                                                                                             |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **data-access**    | `@eightyfourthousand/data-access`    | Supabase clients, auth, domain queries, types, DTOs. The core data layer.                                           |
| **client-graphql** | `@eightyfourthousand/client-graphql` | Typed GraphQL client functions. Requests go via `fetch`. Codegen types each operation written in its function file. |
| **design-system**  | `@eightyfourthousand/design-system`  | 49 UI components built on Radix UI + Tailwind + CVA. Has Storybook.                                                 |
| **lib-editing**    | `@eightyfourthousand/lib-editing`    | TipTap editor integration. Passage ↔ editor node transformations, 42 custom extensions, exporters.                  |
| **lib-explore**    | `@lib-explore`                       | Chat-based exploration interface. Lamatic API integration for AI workflows.                                         |
| **lib-search**     | `@lib-search`                        | Search functionality. Server actions calling Supabase RPC. UI components for results.                               |
| **lib-lexicon**    | `@eightyfourthousand/lib-lexicon`    | Third-party dictionaries: import (StarDict reader, transliteration, normalization) and lookup.                      |
| **lib-user**       | `@lib-user`                          | User profile management, login components, session context, library pages.                                          |
| **lib-agent**      | `@eightyfourthousand/lib-agent`      | Model Context Protocol server factory. Creates MCP tool handlers for Next.js API routes.                            |
| **lib-instr**      | `@eightyfourthousand/lib-instr`      | PostHog analytics integration. Browser client, feature flags, provider, hooks.                                      |
| **lib-utils**      | `@eightyfourthousand/lib-utils`      | Shared utilities: `cn()` class merging, comparison helpers, text highlighting, React hooks, string manipulation.    |

## Dependency Flow

```
Apps (web-main, web-reader, web-editor, api-mcp)
  ├── lib-user (auth UI, session)
  ├── lib-editing (editor, reader components)
  ├── lib-search (search UI and server actions)
  ├── lib-explore (AI exploration)
  ├── lib-instr (analytics)
  ├── client-graphql (GraphQL queries)
  │   └── data-access (types, DTOs)
  ├── design-system (UI components)
  │   └── lib-utils (cn, helpers)
  └── data-access (direct Supabase access)

api-graphql
  ├── lib-lexicon (dictionary lookup)
  └── data-access (Supabase queries, types)
```
