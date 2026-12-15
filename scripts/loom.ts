import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { ALL_ATLAS_CAPTURE_SCREENS } from '@/lib/design/screen-atlas';
import { buildLoomAstraPrompt, buildLoomSsotPacket } from '@/lib/loom/ssot';
import { LOOM_VARIANT_IDS, type LoomVariantId } from '@/lib/loom/types';

const ROOT = process.cwd();
const STUDIES_DIR = resolve(ROOT, 'components/loom/studies');
const REGISTRY_PATH = resolve(ROOT, 'components/loom/registry.ts');
const TASTE_PATH = resolve(ROOT, 'docs/design/TASTE.md');
const SHOTS_DIR = resolve(ROOT, 'docs/design/atlas-shots');

function toPascal(slug: string): string {
  return slug
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function toCamel(slug: string): string {
  const p = toPascal(slug);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

function resolveCodexBinary(): { bin: string; prefixArgs: string[] } | null {
  if (process.env.CODEX_CLI_PATH && existsSync(process.env.CODEX_CLI_PATH)) {
    return { bin: process.env.CODEX_CLI_PATH, prefixArgs: [] };
  }
  const winApps = 'C:\\Program Files\\WindowsApps';
  if (existsSync(winApps)) {
    try {
      const dirs = readdirSync(winApps)
        .filter((name) => name.startsWith('OpenAI.Codex_'))
        .sort()
        .reverse();
      for (const dir of dirs) {
        const candidate = join(winApps, dir, 'app', 'resources', 'codex.exe');
        if (existsSync(candidate)) return { bin: candidate, prefixArgs: [] };
      }
    } catch {
      // WindowsApps may restrict directory listing depending on elevation; fall through.
    }
  }
  const where = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['codex'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (where.status === 0 && where.stdout.trim()) {
    return { bin: where.stdout.trim().split(/\r?\n/)[0]!, prefixArgs: [] };
  }
  if (process.platform === 'win32') {
    const wslCheck = spawnSync('wsl', ['-d', 'Ubuntu-24.04', '-u', 'yagi', '--', 'which', 'codex'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (wslCheck.status === 0 && wslCheck.stdout.trim()) {
      return { bin: 'wsl', prefixArgs: ['-d', 'Ubuntu-24.04', '-u', 'yagi', '--', 'codex'] };
    }
  }
  return null;
}

function flagValue(argv: string[], flag: string): string | null {
  const idx = argv.indexOf(flag);
  if (idx === -1 || !argv[idx + 1]) return null;
  return argv[idx + 1]!;
}

function listStudies() {
  if (!existsSync(STUDIES_DIR)) {
    console.log('No LOOM studies yet.');
    return;
  }
  const dirs = readdirSync(STUDIES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const dir of dirs) {
    const metaPath = join(STUDIES_DIR, dir.name, 'meta.ts');
    if (!existsSync(metaPath)) continue;
    const raw = readFileSync(metaPath, 'utf8');
    const title = /title:\s*'([^']+)'/.exec(raw)?.[1] ?? dir.name;
    const screenId = /screenId:\s*'([^']+)'/.exec(raw)?.[1] ?? '-';
    const status = /status:\s*'([^']+)'/.exec(raw)?.[1] ?? 'reviewing';
    const picked = /selectedVariant:\s*'([ABCD])'/.exec(raw)?.[1];
    const pickedDesktop = /selectedDesktopVariant:\s*'([ABCD])'/.exec(raw)?.[1] ?? picked;
    const pickedMobile = /selectedMobileVariant:\s*'([ABCD])'/.exec(raw)?.[1] ?? picked;
    const pickedTag =
      pickedDesktop && pickedMobile && pickedDesktop !== pickedMobile
        ? `${pickedDesktop}/${pickedMobile}`
        : pickedDesktop ?? '?';
    console.log(
      `${dir.name.padEnd(26)} ${screenId.padEnd(28)} ${status === 'selected' ? `selected(${pickedTag})`.padEnd(13) : 'reviewing'.padEnd(13)}  ${title}`,
    );
  }
}

function registerStudyInRegistry(slug: string) {
  const raw = readFileSync(REGISTRY_PATH, 'utf8');
  if (raw.includes(`'${slug}':`)) return;

  const camel = toCamel(slug);
  const pascal = toPascal(slug);
  const importBlock = [
    `import { STUDY_META as ${camel}Meta } from './studies/${slug}/meta';`,
    `import ${pascal}A from './studies/${slug}/variant-a';`,
    `import ${pascal}B from './studies/${slug}/variant-b';`,
    `import ${pascal}C from './studies/${slug}/variant-c';`,
    `import ${pascal}D from './studies/${slug}/variant-d';`,
  ].join('\n');

  const entryBlock = [
    `  '${slug}': {`,
    `    meta: ${camel}Meta,`,
    `    components: {`,
    `      A: ${pascal}A,`,
    `      B: ${pascal}B,`,
    `      C: ${pascal}C,`,
    `      D: ${pascal}D,`,
    `    },`,
    `  },`,
  ].join('\n');

  const next = raw
    .replace('// @loom-registry-imports', `// @loom-registry-imports\n${importBlock}`)
    .replace('// @loom-registry-entries', `// @loom-registry-entries\n${entryBlock}`);
  writeFileSync(REGISTRY_PATH, next, 'utf8');
}

function scaffoldVariantTemplate(id: LoomVariantId, title: string, theme: 'light' | 'dark'): string {
  const isDark = theme === 'dark';
  return `'use client';

import { STUDY_FIXTURE } from './fixture';

export default function Variant${id}({ state }: { state: string }) {
  return (
    <div className="min-h-screen ${isDark ? 'bg-[#08080A] text-[#EFEFF1]' : 'bg-white text-[#09090B]'} px-6 py-12">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-2 border-b ${isDark ? 'border-white/[0.08]' : 'border-[#09090B]/[0.08]'} pb-6">
          <p className="font-mono text-xs uppercase ${isDark ? 'text-[#FF58AE]' : 'text-[#CC1573]'}">
            Variant ${id} · {state}
          </p>
          <h1 className="text-3xl font-bold tracking-[-0.03em]">{STUDY_FIXTURE.heading}</h1>
          <p className="text-sm ${isDark ? 'text-[#A1A1AA]' : 'text-[#52525B]'}">{STUDY_FIXTURE.lede}</p>
        </header>
        <div className="rounded-2xl border ${isDark ? 'border-white/[0.08] bg-[#101013]' : 'border-[#09090B]/[0.08] bg-[#F6F6F7]'} p-8 text-sm">
          ${title} — Variant ${id} 초안 슬롯 (state: {state})
        </div>
      </div>
    </div>
  );
}
`;
}

function createStudy(argv: string[]) {
  const slug = argv[0];
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error('Usage: npm run loom -- new <kebab-slug> --screen <screenId> --brief "<intent>" [--title "<title>"] [--astra]');
  }
  const screenId = flagValue(argv, '--screen');
  const brief = flagValue(argv, '--brief');
  if (!screenId || !brief) {
    throw new Error('Both --screen <screenId> and --brief "<intent>" are required.');
  }
  const entry = ALL_ATLAS_CAPTURE_SCREENS.find((item) => item.id === screenId);
  if (!entry) {
    throw new Error(`Unknown screenId "${screenId}". Check lib/design/screen-atlas.ts.`);
  }
  const title = flagValue(argv, '--title') ?? `${entry.title.ko} 4시안 비교`;
  const targetDir = join(STUDIES_DIR, slug);
  if (existsSync(targetDir)) {
    throw new Error(`Study "${slug}" already exists at ${targetDir}`);
  }

  const tasteMarkdown = existsSync(TASTE_PATH) ? readFileSync(TASTE_PATH, 'utf8') : '';
  const targetFilePath = resolve(ROOT, entry.file);
  const targetSource = existsSync(targetFilePath) ? readFileSync(targetFilePath, 'utf8') : '';
  const packet = buildLoomSsotPacket({ screenId, brief, tasteMarkdown, targetSource });
  const surface: 'consumer' | 'brand' | 'admin' = entry.surface.startsWith('brand')
    ? 'brand'
    : entry.surface === 'admin'
      ? 'admin'
      : 'consumer';
  const today = new Date().toISOString().slice(0, 10);

  mkdirSync(targetDir, { recursive: true });

  writeFileSync(
    join(targetDir, 'fixture.ts'),
    `export const STUDY_FIXTURE = {
  heading: ${JSON.stringify(entry.title.ko)},
  lede: ${JSON.stringify(entry.intent.ko)},
  primaryCta: ${JSON.stringify(entry.primaryAction.ko)},
  emptyText: '아직 표시할 항목이 없어요.',
  states: [
    { id: 'default', label: '기본 상태' },
    { id: 'active', label: '선택/활성 상태' },
    { id: 'empty', label: '빈 상태' },
  ] as const,
} as const;
`,
    'utf8',
  );

  writeFileSync(
    join(targetDir, 'meta.ts'),
    `import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: ${JSON.stringify(slug)},
  title: ${JSON.stringify(title)},
  screenId: ${JSON.stringify(entry.id)},
  targetFile: ${JSON.stringify(entry.file)},
  samplePath: ${JSON.stringify(entry.samplePath)},
  surface: ${JSON.stringify(surface)},
  theme: ${JSON.stringify(packet.theme)},
  brief: ${JSON.stringify(brief)},
  createdAt: ${JSON.stringify(today)},
  status: 'reviewing',
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Editorial Minimal',
      engine: 'gemini',
      thesis: '현재 SSOT 구조에서 불필요한 시각 노이즈를 걷어낸 정제안',
      highlights: ['기존 동선 유지', '타이포·여백 정돈'],
    },
    {
      id: 'B',
      label: 'SOTA Reference',
      engine: 'gemini',
      thesis: '레퍼런스 서비스의 정보 위계를 TWINGS 토큰으로 이식한 안',
      highlights: ['시선 유도 강화', '명확한 단일 행동'],
    },
    {
      id: 'C',
      label: 'Flow & Density',
      engine: 'claude',
      thesis: '클릭 수와 스크롤 깊이를 줄여 탐색 밀도를 재구성한 안',
      highlights: ['빠른 상태 전환', '모바일 우선 밀도'],
    },
    {
      id: 'D',
      label: 'Astra 6.3 Challenger',
      engine: 'astra-6.3',
      thesis: 'GPT Astra 6.3 (ultra) 기반 Think outside the box 실험안',
      highlights: ['새로운 공간 해석', '공통 한국어 픽스처 고정'],
    },
  ],
};
`,
    'utf8',
  );

  for (const id of LOOM_VARIANT_IDS) {
    writeFileSync(
      join(targetDir, `variant-${id.toLowerCase()}.tsx`),
      scaffoldVariantTemplate(id, title, packet.theme),
      'utf8',
    );
  }

  registerStudyInRegistry(slug);

  const promptPath = join(os.tmpdir(), `twings-loom-${slug}-astra-prompt.md`);
  const astraPrompt = buildLoomAstraPrompt({
    studySlug: slug,
    variantFileRel: `components/loom/studies/${slug}/variant-d.tsx`,
    fixtureFileRel: `components/loom/studies/${slug}/fixture.ts`,
    packet,
  });
  writeFileSync(promptPath, astraPrompt, 'utf8');

  console.log(`[loom] Created study "${slug}" -> http://localhost:3000/loom/${slug}`);
  console.log(`[loom] SSOT prompt saved -> ${promptPath}`);

  if (argv.includes('--astra')) {
    runAstraSlot(slug);
  }
}

function runAstraSlot(slug: string) {
  if (!slug) throw new Error('Usage: npm run loom -- astra <study-slug>');
  const metaPath = join(STUDIES_DIR, slug, 'meta.ts');
  if (!existsSync(metaPath)) throw new Error(`Study "${slug}" not found at ${metaPath}`);

  const metaRaw = readFileSync(metaPath, 'utf8');
  const screenId = /screenId:\s*'([^']+)'/.exec(metaRaw)?.[1];
  const brief = /brief:\s*(?:'([^']+)'|"([^"]+)")/.exec(metaRaw)?.[1] ?? /brief:\s*(?:'([^']+)'|"([^"]+)")/.exec(metaRaw)?.[2] ?? '';
  if (!screenId) throw new Error(`Could not read screenId from ${metaPath}`);

  const entry = ALL_ATLAS_CAPTURE_SCREENS.find((item) => item.id === screenId);
  if (!entry) throw new Error(`Unknown screenId "${screenId}" in ${metaPath}`);

  const tasteMarkdown = existsSync(TASTE_PATH) ? readFileSync(TASTE_PATH, 'utf8') : '';
  const targetFilePath = resolve(ROOT, entry.file);
  const targetSource = existsSync(targetFilePath) ? readFileSync(targetFilePath, 'utf8') : '';
  const packet = buildLoomSsotPacket({ screenId, brief, tasteMarkdown, targetSource });
  const prompt = buildLoomAstraPrompt({
    studySlug: slug,
    variantFileRel: `components/loom/studies/${slug}/variant-d.tsx`,
    fixtureFileRel: `components/loom/studies/${slug}/fixture.ts`,
    packet,
  });

  const codex = resolveCodexBinary();
  if (!codex) {
    throw new Error(
      'Codex CLI not found. Set CODEX_CLI_PATH or install Codex desktop/CLI to run Slot D (gpt-6.3-astra).',
    );
  }

  const desktopShot = join(SHOTS_DIR, `${screenId}-desktop.webp`);
  const args = [
    ...codex.prefixArgs,
    'exec',
    '-m',
    'gpt-6.3-astra',
    '-c',
    'model_reasoning_effort="ultra"',
    '-s',
    'workspace-write',
    '-C',
    ROOT,
    ...(existsSync(desktopShot) ? ['-i', desktopShot] : []),
    '-',
  ];

  console.log(`[loom:astra] Generating Variant D for "${slug}" using gpt-6.3-astra (ultra)...`);
  const res = spawnSync(codex.bin, args, {
    input: prompt,
    encoding: 'utf8',
    stdio: ['pipe', 'inherit', 'inherit'],
    windowsHide: true,
  });
  if (res.status !== 0) {
    throw new Error(`Codex Astra 6.3 exited with status ${res.status ?? 1}.`);
  }
  console.log(`[loom:astra] Done -> components/loom/studies/${slug}/variant-d.tsx`);
}

function pickStudyVariant(argv: string[]) {
  const [slug, maybePositional] = argv;
  const parseId = (raw: string | null | undefined): LoomVariantId | null => {
    if (!raw || raw.startsWith('--')) return null;
    const up = raw.trim().toUpperCase() as LoomVariantId;
    return LOOM_VARIANT_IDS.includes(up) ? up : null;
  };
  const positional = parseId(maybePositional);
  const desktopFlag = parseId(flagValue(argv, '--desktop'));
  const mobileFlag = parseId(flagValue(argv, '--mobile'));
  const desktop = desktopFlag ?? positional ?? mobileFlag;
  const mobile = mobileFlag ?? desktopFlag ?? positional;
  const why = flagValue(argv, '--why') ?? '';

  if (!slug || !desktop || !mobile) {
    throw new Error(
      'Usage: npm run loom -- pick <study-slug> <A|B|C|D> [--mobile <A|B|C|D>] [--why "<reason>"]  OR  pick <study-slug> --desktop <A|B|C|D> --mobile <A|B|C|D> --why "<reason>"',
    );
  }

  const metaPath = join(STUDIES_DIR, slug, 'meta.ts');
  if (!existsSync(metaPath)) throw new Error(`Study "${slug}" not found.`);
  let raw = readFileSync(metaPath, 'utf8');
  const title = /title:\s*'([^']+)'/.exec(raw)?.[1] ?? slug;
  const samplePath = /samplePath:\s*'([^']+)'/.exec(raw)?.[1] ?? '/';
  const targetFile = /targetFile:\s*'([^']+)'/.exec(raw)?.[1] ?? '';

  const upsertField = (src: string, key: string, valueLiteral: string, afterLine: string) => {
    const re = new RegExp(`^\\s*${key}:\\s*[^\\n]+$`, 'm');
    if (re.test(src)) {
      return src.replace(re, `  ${key}: ${valueLiteral},`);
    }
    return src.replace(afterLine, `${afterLine}\n  ${key}: ${valueLiteral},`);
  };

  raw = raw.replace(/status:\s*'[^']+'/, "status: 'selected'");
  raw = upsertField(raw, 'selectedVariant', `'${desktop}'`, "  status: 'selected',");
  raw = upsertField(raw, 'selectedDesktopVariant', `'${desktop}'`, `  selectedVariant: '${desktop}',`);
  raw = upsertField(raw, 'selectedMobileVariant', `'${mobile}'`, `  selectedDesktopVariant: '${desktop}',`);
  if (why) {
    raw = upsertField(raw, 'selectionNote', JSON.stringify(why), `  selectedMobileVariant: '${mobile}',`);
  }
  writeFileSync(metaPath, raw, 'utf8');

  const isSplit = desktop !== mobile;
  if (existsSync(TASTE_PATH) && why) {
    const taste = readFileSync(TASTE_PATH, 'utf8');
    const today = new Date().toISOString().slice(0, 10);
    const safeWhy = why.replace(/\|/g, '/');
    const label = isSplit ? `LOOM 확정(Desktop ${desktop}안 · Mobile ${mobile}안)` : `LOOM 확정(${desktop}안)`;
    const rule = isSplit
      ? `TWINGS LOOM 4시안 비교(\`/loom/${slug}\`)에서 **Desktop ${desktop}안 · Mobile ${mobile}안** 반응형 분리 확정 및 나머지 안 기각 사유 기록`
      : `TWINGS LOOM 4시안 비교(\`/loom/${slug}\`)에서 **${desktop}안** 확정 및 나머지 3안 기각 사유 기록`;
    const evidence = isSplit
      ? `\`${targetFile}\`, \`components/loom/studies/${slug}/variant-${desktop.toLowerCase()}.tsx\`, \`components/loom/studies/${slug}/variant-${mobile.toLowerCase()}.tsx\``
      : `\`${targetFile}\`, \`components/loom/studies/${slug}/variant-${desktop.toLowerCase()}.tsx\``;
    const row = `| ${today} | ${title} (\`${samplePath}\`) | ${label} | "${safeWhy}" | ${rule} | ${evidence} |`;
    const anchor = '\n\n## 승인된 우리 화면 캡처';
    const nextTaste = taste.includes(anchor)
      ? taste.replace(anchor, `\n${row}${anchor}`)
      : taste.includes('\n## 승인된 우리 화면 캡처')
        ? taste.replace('\n## 승인된 우리 화면 캡처', `\n${row}\n\n## 승인된 우리 화면 캡처`)
        : `${taste.trimEnd()}\n${row}\n`;
    writeFileSync(TASTE_PATH, nextTaste, 'utf8');
    console.log(`[loom:pick] Recorded decision (${isSplit ? `Desktop ${desktop} / Mobile ${mobile}` : desktop}) into docs/design/TASTE.md`);
  }

  console.log(
    `[loom:pick] Marked "${slug}" -> ${isSplit ? `Desktop ${desktop} / Mobile ${mobile}` : `Variant ${desktop}`} selected. Ready to promote to ${targetFile}`,
  );
}

function runChildTsx(scriptRel: string, args: string[]) {
  const localTsx = resolve(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
  const bin = existsSync(localTsx) ? localTsx : 'npx';
  const fullArgs = existsSync(localTsx) ? [scriptRel, ...args] : ['tsx', scriptRel, ...args];
  const res = spawnSync(bin, fullArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    throw new Error(`${scriptRel} exited with status ${res.status ?? 1}.`);
  }
}

function installDesktopApp() {
  if (process.platform !== 'win32') {
    console.log('[loom:install-app] Desktop shortcut installer is Windows-specific. Open http://127.0.0.1:3300/loom locally.');
    return;
  }
  runChildTsx('scripts/launcher/make-loom-icon.ts', []);
  const vbsPath = resolve(ROOT, 'scripts/launcher/twings-loom.vbs');
  const icoPath = resolve(ROOT, 'scripts/launcher/twings-loom.ico');
  const desktop = join(os.homedir(), 'Desktop');
  const lnkPath = join(desktop, 'TWINGS LOOM.lnk');

  const psLit = (val: string) => `'${val.replace(/'/g, "''")}'`;
  const psScript = [
    '$sh = New-Object -ComObject WScript.Shell',
    `$sc = $sh.CreateShortcut(${psLit(lnkPath)})`,
    "$sc.TargetPath = 'wscript.exe'",
    `$sc.Arguments = ${psLit(`"${vbsPath}"`)}`,
    `$sc.WorkingDirectory = ${psLit(ROOT)}`,
    `$sc.IconLocation = ${psLit(`${icoPath},0`)}`,
    "$sc.Description = 'TWINGS LOOM — 4-Variant Local Prototyping Studio'",
    '$sc.Save()',
    `Write-Host ('[loom:install-app] Installed Desktop App shortcut -> ' + ${psLit(lnkPath)})`,
  ].join('\n');
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    stdio: 'inherit',
    windowsHide: true,
  });
  if (res.status !== 0) {
    throw new Error(`Desktop shortcut installation failed (exit ${res.status ?? 1}).`);
  }
}

function openDesktopApp() {
  if (process.platform !== 'win32') {
    throw new Error('`npm run loom -- open` is supported on Windows. Start `npm run dev` and open /loom.');
  }
  const vbsPath = resolve(ROOT, 'scripts/launcher/twings-loom.vbs');
  if (!existsSync(vbsPath)) {
    throw new Error(`Launcher script not found at ${vbsPath}`);
  }
  const res = spawnSync('wscript.exe', [vbsPath], { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  if (res.status !== 0) {
    throw new Error(`Failed to launch TWINGS LOOM Desktop App (exit ${res.status ?? 1}).`);
  }
  console.log('[loom:open] Launched TWINGS LOOM Desktop App window.');
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'list') listStudies();
  else if (cmd === 'new') createStudy(rest);
  else if (cmd === 'astra') runAstraSlot(rest[0] ?? '');
  else if (cmd === 'pick') pickStudyVariant(rest);
  else if (cmd === 'export') runChildTsx('scripts/loom-export.ts', rest);
  else if (cmd === 'fig') runChildTsx('scripts/loom-fig.ts', rest);
  else if (cmd === 'install-app') installDesktopApp();
  else if (cmd === 'open') openDesktopApp();
  else {
    console.log(
      'Usage: npm run loom -- <list | new <slug> --screen <id> --brief "..." [--astra] | astra <slug> | pick <slug> <A|B|C|D> --why "..." | export [--open] | fig [--open] | install-app | open>',
    );
  }
}

try {
  main();
} catch (err) {
  console.error('[loom] ERROR:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
