import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The folded blog card on a maker's profile and on the account page must not carry the make studio.
 *
 * `post-blocks` reaches `blog-make-studio` → `TwingsStudio` → the director panel, their schemas and zod.
 * A static import of it from the card put all of that in the first load of every profile and account
 * page (the ten studio chunks, 122.9 kB gzip of `/makers/[handle]`'s 320.9 kB) although a card starts
 * folded. The card now fetches the renderer on unfold; this pins the boundary so a later
 * `import { PostBlocks }` cannot quietly bring it back.
 */
const ROOT = resolve(__dirname, '../..');
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveModule(from: string, specifier: string): string {
  const base = specifier.startsWith('@/')
    ? join(ROOT, specifier.slice(2))
    : specifier.startsWith('.')
      ? join(dirname(from), specifier)
      : null;
  // A package: only its name matters here.
  if (base === null) return `pkg:${specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')}`;
  for (const extension of ['', ...EXTENSIONS]) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`unresolved import ${specifier} in ${relative(ROOT, from)}`);
}

/** What the bundler sees: after transpilation an import used only for its types is gone. */
function importsOf(file: string): { fixed: string[]; lazy: string[] } {
  const javascript = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve, isolatedModules: true },
  }).outputText;
  const tree = ts.createSourceFile('module.jsx', javascript, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JSX);
  const fixed: string[] = [];
  const lazy: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      fixed.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) lazy.push(argument.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { fixed, lazy };
}

/** Every module that loads with `entry`: static imports only, an `import()` is a separate download. */
function loadsWith(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [join(ROOT, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.startsWith('pkg:')) continue;
    for (const specifier of importsOf(file).fixed) queue.push(resolveModule(file, specifier));
  }
  return new Set([...seen].map((file) => (file.startsWith('pkg:') ? file : relative(ROOT, file).replace(/\\/g, '/'))));
}

const CARD = 'components/posts/inline-expandable-post-card.tsx';
const STUDIO_FAMILY = [
  'components/posts/post-blocks.tsx',
  'components/posts/blog-make-studio.tsx',
  'components/twings/studio.tsx',
  'components/twings/template-director-panel.tsx',
  'lib/template-director/schema.ts',
  'pkg:zod',
];

describe('the folded blog card does not carry the make studio', () => {
  it('the renderer it would bring really is that heavy (the check below is not vacuous)', () => {
    const blocks = loadsWith('components/posts/post-blocks.tsx');
    for (const module of STUDIO_FAMILY) expect(blocks, module).toContain(module);
  });

  it('nothing of the studio family loads with the card', () => {
    const card = loadsWith(CARD);
    for (const module of STUDIO_FAMILY) expect(card, module).not.toContain(module);
    // Measured when the import was cut: 124 -> 54 client modules on /makers/[handle]. The card itself is small.
    expect(card.size).toBeLessThan(40);
  });

  it('the renderer is fetched on demand instead', () => {
    expect(importsOf(join(ROOT, CARD)).lazy).toEqual(['./post-blocks']);
  });
});
