import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import * as ts from 'typescript';

const SRC = __dirname;

/** Whether an import declaration is erased: type-only, as a whole or name by name. */
const isErased = (node: ts.ImportDeclaration) => {
  const clause = node.importClause;
  return (
    !!clause &&
    (clause.isTypeOnly ||
      (!clause.name &&
        !!clause.namedBindings &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.length > 0 &&
        clause.namedBindings.elements.every((e) => e.isTypeOnly)))
  );
};

/**
 * The module specifiers a file loads at runtime, including dynamic `import()`
 * and `require()`; type-only imports are erased.
 */
function runtimeImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      if (!isErased(node))
        specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      const erased =
        node.isTypeOnly ||
        (!!clause &&
          ts.isNamedExports(clause) &&
          clause.elements.length > 0 &&
          clause.elements.every((e) => e.isTypeOnly));
      if (node.moduleSpecifier && !erased)
        specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isImportEqualsDeclaration(node)) {
      const ref = node.moduleReference;
      if (!node.isTypeOnly && ts.isExternalModuleReference(ref))
        specifiers.push((ref.expression as ts.StringLiteral).text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      const [arg] = node.arguments;
      specifiers.push(
        arg && ts.isStringLiteralLike(arg) ? arg.text : '<dynamic>',
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specifiers;
}

const resolveRelative = (from: string, specifier: string) => {
  const base = resolve(dirname(from), specifier);
  const found = [
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ].find(existsSync);
  if (!found)
    throw new Error(`${specifier} from ${relative(SRC, from)} not found`);
  return found;
};

const ROOT = resolve(SRC, '../../..');

/**
 * What an entry's graph uses that only a browser or Node defines: its files
 * type-checked against the ECMAScript library alone, so `window`, `document`
 * or `process` cannot be found.
 */
function hostGlobals(entry: string): string[] {
  const base = ts.getParsedCommandLineOfConfigFile(
    join(ROOT, 'tsconfig.base.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  const program = ts.createProgram([entry], {
    ...base?.options,
    lib: ['lib.es2022.d.ts'],
    types: [],
    skipLibCheck: true,
    noEmit: true,
  });
  return program
    .getSemanticDiagnostics()
    .filter(
      (d) =>
        d.file?.fileName.startsWith(SRC) &&
        ([2304, 2552, 2580, 2584, 2591].includes(d.code) ||
          // `globalThis.document` and the like.
          ts
            .flattenDiagnosticMessageText(d.messageText, ' ')
            .includes('typeof globalThis')),
    )
    .map(
      (d) =>
        `${relative(SRC, d.file?.fileName ?? '')}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
    );
}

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

/** Specifiers no browser, MCP server or eft bundle can load from these entries. */
const NODE = /^node:|^(fs|path|os|crypto|child_process|stream|util|url)$/;
const CLIENT = /^(react|react-dom|next)(\/|$)/;

const commonRules = (files: string[]) => {
  it('stays out of the package root and the server entry', () => {
    expect(files).not.toContain('index.ts');
    expect(files).not.toContain('ssr.ts');
  });

  it('loads no JSX', () => {
    expect(files.filter((f) => !f.endsWith('.ts'))).toEqual([]);
  });
};

describe('the ops entry point', () => {
  const { files, packages } = moduleGraph(join(SRC, 'ops.ts'));

  it('loads no package, Node module or client at runtime', () => {
    expect([...packages]).toEqual([]);
  });

  commonRules(files);

  it('uses no browser or Node globals', () => {
    expect(hostGlobals(ENTRY)).toEqual([]);
  });

  it('reaches the glossary instance helpers', () => {
    expect(files).toContain('lib/glossary/instances/find.ts');
  });
});

describe('the read entry point', () => {
  const { files, packages } = moduleGraph(join(SRC, 'read.ts'));

  it('loads no Node module, React or Next at runtime', () => {
    expect([...packages].filter((p) => NODE.test(p) || CLIENT.test(p))).toEqual(
      [],
    );
  });

  it('takes lib-utils by its string sub-path, not its root', () => {
    expect(
      [...packages].filter((p) => p.startsWith('@eightyfourthousand/')),
    ).toEqual(
      [...packages].filter((p) => p === '@eightyfourthousand/lib-utils/string'),
    );
  });

  it('touches no browser client or DOM module', () => {
    expect(files.filter((f) => /client-(browser|ssr|server)/.test(f))).toEqual(
      [],
    );
  });

  commonRules(files);

  it('reaches the draft readers', () => {
    expect(files).toContain('lib/read/glossary-instances.ts');
  });
});
