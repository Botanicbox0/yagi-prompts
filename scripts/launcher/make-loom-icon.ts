import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const LOOM_ICON_PATH = resolve('scripts/launcher/twings-loom.ico');

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect x="8" y="8" width="240" height="240" rx="56" fill="#09090B" stroke="#27272A" stroke-width="6"/>
  <rect x="44" y="44" width="76" height="76" rx="18" fill="#F4F4F5"/>
  <rect x="136" y="44" width="76" height="76" rx="18" fill="#27272A" stroke="#52525B" stroke-width="4"/>
  <rect x="44" y="136" width="76" height="76" rx="18" fill="#27272A" stroke="#52525B" stroke-width="4"/>
  <rect x="136" y="136" width="76" height="76" rx="18" fill="#FF58AE"/>
  <circle cx="174" cy="174" r="14" fill="#09090B"/>
</svg>`;

function packPngsToIco(frames: Array<{ size: number; png: Buffer }>): Buffer {
  const count = frames.length;
  const headerSize = 6 + count * 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(count, 4);

  let offset = headerSize;
  frames.forEach((frame, idx) => {
    const pos = 6 + idx * 16;
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, pos);
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, pos + 1);
    header.writeUInt8(0, pos + 2); // color palette
    header.writeUInt8(0, pos + 3); // reserved
    header.writeUInt16LE(1, pos + 4); // planes
    header.writeUInt16LE(32, pos + 6); // bpp
    header.writeUInt32LE(frame.png.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += frame.png.length;
  });

  return Buffer.concat([header, ...frames.map((f) => f.png)]);
}

export async function generateLoomIcon(outPath = LOOM_ICON_PATH): Promise<string> {
  const sizes = [16, 32, 48, 256];
  const svgBuf = Buffer.from(ICON_SVG, 'utf8');
  const frames: Array<{ size: number; png: Buffer }> = [];
  for (const size of sizes) {
    const png = await sharp(svgBuf).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
    frames.push({ size, png });
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, packPngsToIco(frames));
  return outPath;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  generateLoomIcon()
    .then((p) => console.log(`[loom:icon] Generated -> ${p}`))
    .catch((err) => {
      console.error('[loom:icon] FAILED:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
