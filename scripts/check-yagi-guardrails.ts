import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export type GuardrailRule =
  | 'no-higgsfield'
  | 'no-public-secret-env'
  | 'no-retired-yagi-palette'
  | 'no-internal-pipeline-leak-in-public-copy';

export interface GuardrailViolation {
  file: string;
  line: number;
  rule: GuardrailRule;
  message: string;
}

const CODE_RE = /\.[cm]?[jt]sx?$/;
const STYLE_OR_CODE_RE = /\.(?:[cm]?[jt]sx?|css)$/;
const IGNORED_DIRS = new Set(['node_modules', '.next', '.git', '.storage']);

// Blocks any Higgsfield SDK/CLI imports, MCP/API endpoints, and credential env vars (credit burn prevention)
// without false-positiving on creator profile social-link labels ("Higgsfield") or external links.
const HIGGSFIELD_IMPORT_RE = /(?:^|\/)@?higgsfield(?:\/|$|_client)/i;
const HIGGSFIELD_API_RE =
  /(?:mcp|openai-mcp|api|platform)\.higgsfield\.ai|@higgsfield\/cli|\bhiggsfield_client\b|\bHIGGSFIELD_(?:API_KEY|KEY|SECRET|TOKEN)\b|\bHF_KEY\b/i;

const PUBLIC_SECRET_NAME_RE =
  /^NEXT_PUBLIC_.*(?:SECRET|PRIVATE|SERVICE_ROLE|ARK_API_KEY|SUPABASE_SERVICE|WEBHOOK_SECRET|PASSWORD)/i;
const RETIRED_PALETTE_RE = /#(?:ED1E1E|FAD204)\b/i;
const INTERNAL_LEAK_RE =
  /\{\{\s*(?:selfie|face)\s*\}\}|\b(?:RECIPE\s+V2|STAGE\s+01|PLAYBOOK_MODE|nhokkikjkzjalxqsbzuk)\b/;

const AST_PREFILTER_RE =
  /higgsfield|HF_KEY|NEXT_PUBLIC_|\{\{\s*(?:selfie|face)\s*\}\}|RECIPE\s+V2|STAGE\s+01|PLAYBOOK_MODE|nhokkikjkzjalxqsbzuk/i;

function collectFiles(dir: string, pattern: RegExp): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      out.push(...collectFiles(resolve(dir, entry.name), pattern));
    } else if (pattern.test(entry.name)) {
      out.push(resolve(dir, entry.name));
    }
  }
  return out;
}

function lineAt(sourceFile: ts.SourceFile, pos: number): number {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function lineNumberForOffset(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function isPublicCopyFile(relPath: string): boolean {
  return (
    relPath === 'messages/ko.ts' ||
    relPath === 'messages/en.ts' ||
    relPath.startsWith('app/(marketing)/') ||
    relPath.startsWith('components/audience/') ||
    relPath.startsWith('components/campaigns/') ||
    relPath.startsWith('components/prompts/') ||
    relPath.startsWith('components/templates/')
  );
}

function parseTs(filePath: string, text: string): ts.SourceFile {
  const kind = filePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : filePath.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : filePath.endsWith('.js') || filePath.endsWith('.mjs') || filePath.endsWith('.cjs')
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
}

function isProcessEnv(node: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'process' &&
    node.name.text === 'env'
  );
}

export function scanYagiGuardrails(rootDir = process.cwd()): GuardrailViolation[] {
  const violations: GuardrailViolation[] = [];
  const root = resolve(rootDir);

  const codeDirs = ['app', 'components', 'lib', 'scripts', 'messages'];
  const codeFiles = codeDirs.flatMap((d) => collectFiles(resolve(root, d), CODE_RE));

  for (const file of codeFiles) {
    const rel = relative(root, file).replaceAll('\\', '/');
    if (rel === 'scripts/check-yagi-guardrails.ts') continue;

    const text = readFileSync(file, 'utf8');
    if (!AST_PREFILTER_RE.test(text)) continue;

    const ast = parseTs(file, text);
    const checkPublicCopy = isPublicCopyFile(rel);

    function visit(node: ts.Node) {
      // Rule 1: no-higgsfield (SDK/CLI imports, MCP/API endpoints, credential env vars)
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        (HIGGSFIELD_IMPORT_RE.test(node.moduleSpecifier.text) ||
          HIGGSFIELD_API_RE.test(node.moduleSpecifier.text))
      ) {
        violations.push({
          file: rel,
          line: lineAt(ast, node.moduleSpecifier.getStart(ast)),
          rule: 'no-higgsfield',
          message: `Banned Higgsfield SDK/CLI import: "${node.moduleSpecifier.text}"`,
        });
      } else if (ts.isIdentifier(node) && HIGGSFIELD_API_RE.test(node.text)) {
        violations.push({
          file: rel,
          line: lineAt(ast, node.getStart(ast)),
          rule: 'no-higgsfield',
          message: `Banned Higgsfield client/credential identifier: "${node.text}"`,
        });
      } else if (
        (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
        HIGGSFIELD_API_RE.test(node.text)
      ) {
        violations.push({
          file: rel,
          line: lineAt(ast, node.getStart(ast)),
          rule: 'no-higgsfield',
          message: `Banned Higgsfield API/MCP/CLI reference: "${node.text.slice(0, 80)}"`,
        });
      }

      // Rule 2: no-public-secret-env
      if (ts.isPropertyAccessExpression(node) && isProcessEnv(node.expression)) {
        const envName = node.name.text;
        if (PUBLIC_SECRET_NAME_RE.test(envName)) {
          violations.push({
            file: rel,
            line: lineAt(ast, node.getStart(ast)),
            rule: 'no-public-secret-env',
            message: `Secret-like NEXT_PUBLIC env access forbidden: process.env.${envName}`,
          });
        }
      } else if (
        ts.isElementAccessExpression(node) &&
        isProcessEnv(node.expression) &&
        node.argumentExpression &&
        ts.isStringLiteral(node.argumentExpression) &&
        PUBLIC_SECRET_NAME_RE.test(node.argumentExpression.text)
      ) {
        violations.push({
          file: rel,
          line: lineAt(ast, node.getStart(ast)),
          rule: 'no-public-secret-env',
          message: `Secret-like NEXT_PUBLIC env access forbidden: process.env['${node.argumentExpression.text}']`,
        });
      }

      // Rule 4: no-internal-pipeline-leak-in-public-copy
      if (checkPublicCopy) {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node) ||
          ts.isJsxText(node)
        ) {
          const val = node.text;
          const match = val.match(INTERNAL_LEAK_RE);
          if (match) {
            violations.push({
              file: rel,
              line: lineAt(ast, node.getStart(ast)),
              rule: 'no-internal-pipeline-leak-in-public-copy',
              message: `Internal pipeline/ops identifier "${match[0]}" must not appear in public UI/copy`,
            });
          }
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(ast);
  }

  // Rule 3: no-retired-yagi-palette across app/ and components/ (.ts, .tsx, .css)
  const uiFiles = ['app', 'components'].flatMap((d) =>
    collectFiles(resolve(root, d), STYLE_OR_CODE_RE),
  );
  for (const file of uiFiles) {
    const rel = relative(root, file).replaceAll('\\', '/');
    const text = readFileSync(file, 'utf8');
    if (!RETIRED_PALETTE_RE.test(text)) continue;
    const globalRe = new RegExp(RETIRED_PALETTE_RE.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = globalRe.exec(text)) !== null) {
      violations.push({
        file: rel,
        line: lineNumberForOffset(text, m.index),
        rule: 'no-retired-yagi-palette',
        message: `Retired YAGI v1.2 palette hex "${m[0]}" is forbidden on TWINGS surfaces`,
      });
    }
  }

  return violations;
}

const entryArg = process.argv[1];
const isMain =
  typeof entryArg === 'string' && resolve(entryArg) === fileURLToPath(import.meta.url);

if (isMain) {
  const started = performance.now();
  const violations = scanYagiGuardrails(process.cwd());
  const elapsedMs = Math.round(performance.now() - started);
  if (violations.length > 0) {
    console.error(
      `YAGI guardrails check FAILED (${violations.length} violation(s), ${elapsedMs}ms):`,
    );
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
    process.exitCode = 1;
  } else {
    console.log(`YAGI guardrails check PASSED (0 violations, ${elapsedMs}ms)`);
  }
}
