import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import * as ts from 'typescript';

const SRC = __dirname;
const ENTRY = join(SRC, 'ops.ts');

/** The module specifiers a file loads at runtime: type-only imports are erased. */
function runtimeImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const specifiers: string[] = [];
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const erased =
        clause &&
        (clause.isTypeOnly ||
          (!clause.name &&
            clause.namedBindings &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!erased)
        specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      !node.isTypeOnly
    ) {
      specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
    }
  }
  return specifiers;
}

const resolveRelative = (from: string, specifier: string) => {
  const base = resolve(dirname(from), specifier);
  const found = [`${base}.ts`, join(base, 'index.ts')].find(existsSync);
  if (!found)
    throw new Error(`${specifier} from ${relative(SRC, from)} not found`);
  return found;
};

/** Every file the entry loads at runtime, and every package it reaches. */
function moduleGraph(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of runtimeImports(file)) {
      if (specifier.startsWith('.'))
        queue.push(resolveRelative(file, specifier));
      else packages.add(specifier);
    }
  }
  return { files: [...files].map((f) => relative(SRC, f)), packages };
}

describe('the ops entry point', () => {
  const { files, packages } = moduleGraph(ENTRY);

  it('loads no package, Node module or client at runtime', () => {
    expect([...packages]).toEqual([]);
  });

  it('stays out of the package root and the server entry', () => {
    expect(files).not.toContain('index.ts');
    expect(files).not.toContain('ssr.ts');
  });

  it('loads no JSX', () => {
    expect(files.filter((f) => !f.endsWith('.ts'))).toEqual([]);
  });

  it('reaches the glossary instance helpers', () => {
    expect(files).toContain('lib/glossary/instances/find.ts');
  });
});
