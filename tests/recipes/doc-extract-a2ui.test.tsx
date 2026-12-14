import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { RecipeEditor } from '@/components/recipes/recipe-editor';
import {
  buildGarmentStrategyBlock,
  summarizePatchForInteractiveCard,
} from '@/lib/a2ui/creator-format-catalog';
import { administerPlatform } from '@/lib/creator-platform/admin';
import {
  DOCX_MIME,
  extractDocumentContext,
  MAKER_AI_MAX_PDF_BYTES,
  PDF_MIME,
} from '@/lib/makers/doc-extract';
import { MAKER_AV_FILE_MAX_BYTES, MAKER_FORMAT_MAX_BYTES } from '@/lib/recipes/assets';
import {
  completeMakerFormatUpload,
  presignMakerFormatUpload,
  uploadMakerFile,
} from '@/lib/recipes/maker';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ko } from '@/messages/ko';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

function buildMinimalZip(entryName: string, content: Uint8Array, withCentralDirectory = true): Uint8Array {
  const nameBytes = Buffer.from(entryName, 'utf-8');
  const compressed = deflateRawSync(content);

  const lfh = Buffer.alloc(30 + nameBytes.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 6);
  lfh.writeUInt16LE(8, 8); // deflate
  lfh.writeUInt16LE(0, 10);
  lfh.writeUInt16LE(0, 12);
  lfh.writeUInt32LE(0, 14);
  lfh.writeUInt32LE(compressed.length, 18);
  lfh.writeUInt32LE(content.length, 22);
  lfh.writeUInt16LE(nameBytes.length, 26);
  lfh.writeUInt16LE(0, 28);
  nameBytes.copy(lfh, 30);

  if (!withCentralDirectory) {
    return new Uint8Array(Buffer.concat([lfh, compressed]));
  }

  const cdOffset = lfh.length + compressed.length;
  const cd = Buffer.alloc(46 + nameBytes.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt16LE(0, 12);
  cd.writeUInt16LE(0, 14);
  cd.writeUInt32LE(0, 16);
  cd.writeUInt32LE(compressed.length, 20);
  cd.writeUInt32LE(content.length, 24);
  cd.writeUInt16LE(nameBytes.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt16LE(0, 34);
  cd.writeUInt16LE(0, 36);
  cd.writeUInt32LE(0, 38);
  cd.writeUInt32LE(0, 42);
  nameBytes.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return new Uint8Array(Buffer.concat([lfh, compressed, cd, eocd]));
}

describe('Creator Format Studio doc extraction, 200MB A/V caps & Paper White chat SSR', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;
  const maker = viewerOf('free');
  const open = { creators: true };

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-doc-extract-'));
    store = createLocalRenderStore(root);
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: maker.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Approved maker',
    });
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('extracts plain text from valid .docx ZIP (Central Directory & LFH fallback), .txt, and bounded .pdf', () => {
    const xml = Buffer.from(
      '<w:document><w:body><w:p><w:r><w:t>Hello &amp; Co</w:t></w:r></w:p><w:p><w:r><w:t>World</w:t></w:r></w:p></w:body></w:document>',
      'utf-8',
    );
    const docxWithCd = buildMinimalZip('word/document.xml', xml, true);
    const docxRes = extractDocumentContext({ name: 'brief.docx', mime: DOCX_MIME, bytes: docxWithCd });
    expect(docxRes.ok).toBe(true);
    if (docxRes.ok) {
      expect(docxRes.document.kind).toBe('docx');
      expect(docxRes.document.textContent).toBe('Hello & Co\nWorld');
    }

    const docxWithoutCd = buildMinimalZip('word/document.xml', xml, false);
    const fallbackRes = extractDocumentContext({ name: 'fallback.docx', bytes: docxWithoutCd });
    expect(fallbackRes.ok).toBe(true);
    if (fallbackRes.ok) {
      expect(fallbackRes.document.textContent).toBe('Hello & Co\nWorld');
    }

    const txtRes = extractDocumentContext({
      name: 'notes.md',
      bytes: Buffer.from('Editorial lighting guide\nShot 1: close-up', 'utf-8'),
    });
    expect(txtRes).toEqual({
      ok: true,
      document: {
        name: 'notes.md',
        kind: 'text',
        mime: 'text/plain',
        textContent: 'Editorial lighting guide\nShot 1: close-up',
      },
    });

    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF', 'ascii');
    const pdfRes = extractDocumentContext({ name: 'storyboard.pdf', mime: PDF_MIME, bytes: pdfBytes });
    expect(pdfRes.ok).toBe(true);
    if (pdfRes.ok) {
      expect(pdfRes.document.kind).toBe('pdf');
      expect(pdfRes.document.base64).toBe(pdfBytes.toString('base64'));
    }

    const oversizedPdf = new Uint8Array(MAKER_AI_MAX_PDF_BYTES + 1);
    oversizedPdf.set(Buffer.from('%PDF-', 'ascii'), 0);
    expect(extractDocumentContext({ name: 'huge.pdf', mime: PDF_MIME, bytes: oversizedPdf })).toEqual({
      ok: false,
      code: 'too_large',
    });
  });

  it('enforces 200MB A/V & 500MB format caps, presigns audio references, and rejects audio as example', async () => {
    expect(MAKER_AV_FILE_MAX_BYTES).toBe(200 * 1024 * 1024);
    expect(MAKER_FORMAT_MAX_BYTES).toBe(500 * 1024 * 1024);

    const formatId = randomUUID();
    const audioPresign = await presignMakerFormatUpload(
      { sql: h.sql, store },
      maker,
      { formatId, role: 'reference', mime: 'audio/mpeg', bytes: 12 * 1024 * 1024 },
      open,
    );
    expect(audioPresign).toMatchObject({ mode: 'direct', mime: 'audio/mpeg' });

    const presigningStore: RenderStore = {
      ...store,
      signedUploadUrl: async (key) => `https://r2.invalid/${key}`,
    };
    const audioR2Presign = await presignMakerFormatUpload(
      { sql: h.sql, store: presigningStore },
      maker,
      { formatId, role: 'reference', mime: 'audio/mpeg', bytes: 180 * 1024 * 1024 },
      open,
    );
    expect(audioR2Presign).toMatchObject({
      mode: 'presigned',
      mime: 'audio/mpeg',
    });

    await expect(
      presignMakerFormatUpload(
        { sql: h.sql, store },
        maker,
        { formatId, role: 'example', mime: 'audio/mpeg', bytes: 12 * 1024 * 1024 },
        open,
      ),
    ).rejects.toThrow('bad_file');

    const fakeWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00');
    await expect(
      uploadMakerFile({ sql: h.sql, store }, maker, { formatId, role: 'example', bytes: fakeWav }, open),
    ).rejects.toThrow('bad_file');

    const storedAudioRef = await uploadMakerFile(
      { sql: h.sql, store },
      maker,
      { formatId, role: 'reference', bytes: fakeWav },
      open,
    );
    expect(storedAudioRef.kind).toBe('audio');
    expect(storedAudioRef.role).toBe('reference');

    await expect(
      completeMakerFormatUpload(
        { sql: h.sql, store },
        maker,
        { formatId, uploadId: `upl_${'a'.repeat(32)}`, role: 'example', mime: 'audio/mpeg' },
        open,
      ),
    ).rejects.toThrow('bad_file');
  });

  it('builds Nano Banana 3 garment strategy & workflow summary cards from catalog helpers', () => {
    expect(
      buildGarmentStrategyBlock({ medium: 'video', firstImageRefIndex: 0, hasGarmentSheetStep: false }),
    ).toEqual({
      kind: 'garment_strategy',
      recommended: 'two_panel_sheet',
      applied: false,
      firstImageRefIndex: 1,
    });
    expect(buildGarmentStrategyBlock({ medium: 'image', firstImageRefIndex: 0, hasGarmentSheetStep: false })).toBeNull();

    const summary = summarizePatchForInteractiveCard(
      {
        medium: 'video',
        look: 'female',
        steps: [
          {
            kind: 'image',
            engine: 'nano-banana-3',
            text: '2-panel garment sheet',
            aspect: '16:9',
            duration: 5,
            resolution: '720p',
          },
          {
            kind: 'video',
            engine: 'happywan',
            text: 'Editorial runway walk',
            aspect: '9:16',
            duration: 10,
            resolution: '720p',
          },
        ],
      },
      { medium: 'video', look: 'any', applied: true },
    );
    expect(summary).toEqual({
      kind: 'workflow_summary',
      medium: 'video',
      look: 'female',
      stepCount: 2,
      engineLabel: 'HappyWan',
      applied: true,
    });
  });

  it('renders minimal Paper White RecipeEditor chat-first UX without transition-all or internal A2UI leaks', () => {
    const html = renderToString(
      <RecipeEditor
        copy={ko.makerRecipe}
        formatId={randomUUID()}
        draft={null}
        engines={[
          { id: 'happywan', label: 'HappyWan', kind: 'video', minDuration: 2, maxDuration: 45, resolutions: ['720p', '1080p'] },
          { id: 'seedream-5.5', label: 'Seedream 5.5', kind: 'image' },
          { id: 'nano-banana-3', label: 'Nano Banana 3', kind: 'image' },
          { id: 'gpt-image-2.6-flare', label: 'GPT Image 2.6 Flare', kind: 'image' },
        ]}
        aspects={{ image: ['4:5', '1:1', '9:16'], video: ['9:16', '16:9', '4:5'] }}
        hasSelfie
        selfieHref="/identity/selfie"
        workspaceHref="/creators/workspace"
        testLimit={5}
        locale="ko"
      />,
    );

    for (const marker of [
      '어떤 템플릿을 만들고 싶으신가요?',
      'data-chat-starter-medium="image"',
      'data-chat-starter-medium="video"',
      'data-copilot-universal-attach',
      'data-studio-advanced-drawer-toggle',
      'data-studio-advanced-drawer',
      'data-example-dropzone',
      'data-deliverable-poster',
      'data-deliverable-title-ko',
      'data-deliverable-title-en',
    ]) {
      expect(html).toContain(marker);
    }
    expect(html).not.toContain('transition-all');
    expect(html).not.toContain('A2UI');
  });
});
