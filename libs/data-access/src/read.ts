// Read helpers that take the caller's client: no package root, React, DOM or
// Node, so the browser, the MCP server and eft can all load them. entry-points.spec.ts
// keeps this module graph that way.
export * from './lib/read';
