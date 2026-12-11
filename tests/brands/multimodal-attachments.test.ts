import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Viewer } from '@/lib/auth/viewer';
import { createLocalStorageDriver } from '@/lib/storage/local-driver';
import { completeBrandAttachment, reserveBrandAttachment } from '@/lib/brands/workspace/service';
import { BRAND_ATTACHMENT_LIMITS } from '@/lib/brands/workspace/schemas';
import { freshDb, runner } from '../helpers/pglite';

const dirs: string[] = [];
const dbs: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  while (dbs.length) await dbs.pop()!.close();
});

async function seedProjectFixture() {
  const db = await freshDb();
  dbs.push(db);
  const sql = runner(db);
  const userId = randomUUID();
  const orgId = randomUUID();
  const projectId = randomUUID();
  await sql.query(`insert into auth.users(id) values($1)`, [userId]);
  await sql.query(`insert into profiles(id, email) values($1, $2)`, [userId, 'owner@brand.example']);
  await sql.query(`insert into brand_organizations(id, name, created_by, request_id) values($1, 'Brand Test', $2, $3)`, [
    orgId,
    userId,
    randomUUID(),
  ]);
  await sql.query(
    `insert into brand_memberships(id, organization_id, user_id, role, status) values($1, $2, $3, 'owner', 'active')`,
    [randomUUID(), orgId, userId],
  );
  await sql.query(
    `insert into brand_projects(id, organization_id, title, objective, production_mode, created_by, request_id) values($1, $2, 'Campaign', 'Launch', 'creator', $3, $4)`,
    [projectId, orgId, userId, randomUUID()],
  );
  const dir = mkdtempSync(join(tmpdir(), 'twings-mm-att-'));
  dirs.push(dir);
  const storage = createLocalStorageDriver(dir);
  const viewer: Viewer = {
    tier: 'free',
    userId,
    email: 'owner@brand.example',
    isAdmin: false,
    locale: 'ko',
  };
  return { sql, storage, viewer, projectId };
}

async function uploadAndComplete(
  ctx: Awaited<ReturnType<typeof seedProjectFixture>>,
  opts: { name: string; mime: keyof typeof BRAND_ATTACHMENT_LIMITS; bytes: Uint8Array; purpose?: 'workspace' | 'contract' },
) {
  const reserved = await reserveBrandAttachment(
    { sql: ctx.sql, storage: ctx.storage, verifiedEmail: 'owner@brand.example' },
    ctx.viewer,
    {
      purpose: opts.purpose ?? 'workspace',
      projectId: ctx.projectId,
      requestId: randomUUID(),
      name: opts.name,
      mime: opts.mime,
      sizeBytes: opts.bytes.byteLength,
    },
  );
  expect(reserved.ok).toBe(true);
  if (!reserved.ok) throw new Error('reserve failed');
  const row = (
    await ctx.sql.query<{ storage_key: string }>('select storage_key from brand_attachments where id = $1', [
      reserved.id,
    ])
  ).rows[0]!;
  await ctx.storage.putStaging(row.storage_key, Buffer.from(opts.bytes), opts.mime);
  return completeBrandAttachment({ sql: ctx.sql, storage: ctx.storage, verifiedEmail: 'owner@brand.example' }, ctx.viewer, reserved.id);
}

describe('multimodal brand attachments (0240 migration + magic-byte validation)', () => {
  it('completes valid audio, quicktime/gif, office, plain text, and image/pdf attachments', async () => {
    const ctx = await seedProjectFixture();
    const cases: Array<{ name: string; mime: keyof typeof BRAND_ATTACHMENT_LIMITS; bytes: Uint8Array }> = [
      { name: 'voiceover.mp3', mime: 'audio/mpeg', bytes: Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00]) },
      { name: 'bgm.wav', mime: 'audio/wav', bytes: Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'binary') },
      { name: 'voice.ogg', mime: 'audio/ogg', bytes: Buffer.from('OggS\x00\x02\x00\x00', 'binary') },
      { name: 'clip.mov', mime: 'video/quicktime', bytes: Buffer.from('\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00', 'binary') },
      { name: 'loop.gif', mime: 'image/gif', bytes: Buffer.from('GIF89a\x01\x00\x01\x00', 'binary') },
      { name: 'deck.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', bytes: Buffer.from('PK\x03\x04\x14\x00[Content_Types].xml\x00ppt/presentation.xml', 'binary') },
      { name: 'brief.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: Buffer.from('PK\x03\x04\x14\x00[Content_Types].xml\x00word/document.xml', 'binary') },
      { name: 'notes.md', mime: 'text/markdown', bytes: Buffer.from('# Launch brief\nInstagram Reels + TikTok\n', 'utf8') },
      { name: 'hangul-split.txt', mime: 'text/plain', bytes: Buffer.concat([Buffer.alloc(65_535, 0x41), Buffer.from('가나다라마바사', 'utf8')]) },
      { name: 'legacy-kr.csv', mime: 'text/csv', bytes: Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0x2c, 0x33, 0x30, 0x0a]) },
      { name: 'deck.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.7\n%%EOF\n', 'utf8') },
    ];

    for (const item of cases) {
      const outcome = await uploadAndComplete(ctx, item);
      expect(outcome.ok, `${item.mime} should complete`).toBe(true);
      const expectedSha = createHash('sha256').update(item.bytes).digest('hex');
      if (outcome.ok) {
        const stored = (
          await ctx.sql.query<{ status: string; mime: string; sha256: string }>(
            'select status, mime, sha256 from brand_attachments where id = $1',
            [outcome.id],
          )
        ).rows[0]!;
        expect(stored).toEqual({ status: 'ready', mime: item.mime, sha256: expectedSha });
      }
    }
  });

  it('rejects mismatched magic bytes, binary NUL payloads posing as text/plain, and non-PDF contracts', async () => {
    const ctx = await seedProjectFixture();
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const spoofedAudio = await uploadAndComplete(ctx, { name: 'fake.mp3', mime: 'audio/mpeg', bytes: pngBytes });
    expect(spoofedAudio).toEqual({ ok: false, code: 'invalid' });

    const binaryText = await uploadAndComplete(ctx, {
      name: 'bad.txt',
      mime: 'text/plain',
      bytes: Buffer.from([0x41, 0x42, 0x00, 0x43]),
    });
    expect(binaryText).toEqual({ ok: false, code: 'invalid' });

    const spoofedZipAsDocx = await uploadAndComplete(ctx, {
      name: 'random.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: Buffer.from('PK\x03\x04\x14\x00plain-zip-payload.txt', 'binary'),
    });
    expect(spoofedZipAsDocx).toEqual({ ok: false, code: 'invalid' });

    const invalidHighBytesCsv = await uploadAndComplete(ctx, {
      name: 'corrupt.csv',
      mime: 'text/csv',
      bytes: Buffer.from([0x80, 0xff, 0xfe, 0x81]),
    });
    expect(invalidHighBytesCsv).toEqual({ ok: false, code: 'invalid' });

    const nonPdfContract = await reserveBrandAttachment(
      { sql: ctx.sql, storage: ctx.storage, verifiedEmail: 'owner@brand.example' },
      ctx.viewer,
      {
        purpose: 'contract',
        projectId: ctx.projectId,
        requestId: randomUUID(),
        name: 'contract.docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: 128,
      },
    );
    expect(nonPdfContract).toEqual({ ok: false, code: 'invalid', field: 'mime' });
  });
});
