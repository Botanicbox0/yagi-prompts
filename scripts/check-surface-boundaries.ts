import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface BoundaryViolation {
  sourceFile: string;
  targetFile: string;
  specifier: string;
  rule: string;
}

const SOURCE_RE = /\.[cm]?[jt]sx?$/;

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...collectFiles(full));
      } else if (SOURCE_RE.test(entry.name)) {
        out.push(full);
      }
    }
  } catch {
    return out;
  }
  return out;
}

function runtimeImportSpecifiers(sourceFile: ts.SourceFile): string[] {
  const out: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (clause?.isTypeOnly) return;
      if (
        clause &&
        !clause.name &&
        clause.namedBindings &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.every((el) => el.isTypeOnly)
      ) {
        return;
      }
      out.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return out;
}

function resolveRelativeTarget(
  root: string,
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
): string | null {
  const stem = specifier.startsWith('@/')
    ? resolve(root, specifier.slice(2))
    : specifier.startsWith('.')
      ? resolve(dirname(fromFile), specifier)
      : null;
  if (!stem) return null;

  const candidates = [
    stem,
    `${stem}.ts`,
    `${stem}.tsx`,
    `${stem}.js`,
    `${stem}.jsx`,
    resolve(stem, 'index.ts'),
    resolve(stem, 'index.tsx'),
  ];
  const matched = candidates.find((candidate) => knownFiles.has(candidate));
  return matched ? relative(root, matched).replaceAll('\\', '/') : null;
}

function ruleForBoundary(sourceRel: string, targetRel: string): string | null {
  const isConsumerSurface =
    sourceRel.startsWith('app/(marketing)/') ||
    sourceRel.startsWith('app/(app)/') ||
    sourceRel.startsWith('components/prompts/') ||
    sourceRel.startsWith('components/templates/');

  const isBrandSurface =
    sourceRel.startsWith('app/(brand)/') ||
    sourceRel.startsWith('components/brand-studio/');

  const targetIsAdmin =
    targetRel.startsWith('app/(admin)/') || targetRel.startsWith('components/admin/');
  const targetIsBrandApp = targetRel.startsWith('app/(brand)/');

  if (isConsumerSurface && (targetIsAdmin || targetIsBrandApp)) {
    return 'consumer-must-not-import-admin-or-brand-app';
  }
  if (isBrandSurface && targetIsAdmin) {
    return 'brand-must-not-import-admin';
  }
  return null;
}

/**
 * Known legacy staff-on-brand-host seam (`docs/BRAND-STAFF-ACCESS.md`): studio staff visiting
 * `/brand/projects/[id]` render `OutcomeBanner` and `BrandStatusForms`. Locked to exact file pairs
 * so ZERO new cross-surface imports can be introduced.
 */
const LEGACY_SURFACE_SEAMS = new Set([
  'app/(brand)/brand/projects/[id]/page.tsx -> components/admin/chrome.tsx',
  'app/(brand)/brand/projects/[id]/page.tsx -> components/admin/brand-status.tsx',
]);

export function checkSurfaceBoundaries(root = process.cwd()): {
  checkedFiles: number;
  allowlistedLegacyEdges: number;
  violations: BoundaryViolation[];
} {
  const files = ['app', 'components', 'lib'].flatMap((dir) => collectFiles(resolve(root, dir)));
  const knownFiles = new Set(files);
  const violations: BoundaryViolation[] = [];
  let allowlistedLegacyEdges = 0;

  for (const file of files) {
    const sourceRel = relative(root, file).replaceAll('\\', '/');
    if (!sourceRel.startsWith('app/') && !sourceRel.startsWith('components/')) continue;

    const text = readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    for (const specifier of runtimeImportSpecifiers(ast)) {
      const targetRel = resolveRelativeTarget(root, file, specifier, knownFiles);
      if (!targetRel) continue;
      const rule = ruleForBoundary(sourceRel, targetRel);
      if (rule) {
        if (LEGACY_SURFACE_SEAMS.has(`${sourceRel} -> ${targetRel}`)) {
          allowlistedLegacyEdges++;
          continue;
        }
        violations.push({ sourceFile: sourceRel, targetFile: targetRel, specifier, rule });
      }
    }
  }

  return { checkedFiles: files.length, allowlistedLegacyEdges, violations };
}

const entryArg = process.argv[1];
const isMain =
  typeof entryArg === 'string' &&
  resolve(entryArg) === fileURLToPath(import.meta.url);

if (isMain) {
  const { checkedFiles, allowlistedLegacyEdges, violations } = checkSurfaceBoundaries(process.cwd());
  if (violations.length > 0) {
    console.error(`Surface boundary check FAILED (${violations.length} violation(s)):`);
    for (const v of violations) {
      console.error(`  [${v.rule}] ${v.sourceFile} -> ${v.targetFile} (${v.specifier})`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `Surface boundary check PASSED: ${checkedFiles} files verified (${allowlistedLegacyEdges} legacy staff seams allowlisted)`,
    );
  }
}
