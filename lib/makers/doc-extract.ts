import { inflateRawSync } from 'node:zlib';

/**
 * Zero-dependency server document context extractor for Creator Format Studio chat:
 * - `.docx`: reads Central Directory / Local File Headers (`node:zlib` inflateRawSync) -> `word/document.xml` plain text
 * - `.txt` / `.md` / `.json` / `.csv`: UTF-8 text (clamped to `MAKER_AI_MAX_DOC_CHARS`)
 * - `.pdf`: `%PDF-` header validation + base64 inline block (up to `MAKER_AI_MAX_PDF_BYTES`)
 */

export const MAKER_AI_MAX_DOC_CHARS = 24_000;
export const MAKER_AI_MAX_DOCX_BYTES = 15 * 1024 * 1024;
export const MAKER_AI_MAX_PDF_BYTES = 12 * 1024 * 1024;
export const MAKER_AI_MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_DOCX_XML_INFLATED_BYTES = 4 * 1024 * 1024;

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PDF_MIME = 'application/pdf';

export type ExtractedDocKind = 'pdf' | 'docx' | 'text';

export interface ExtractedDocumentContext {
  name: string;
  kind: ExtractedDocKind;
  mime: string;
  textContent?: string;
  base64?: string;
}

export type ExtractDocumentResult =
  | { ok: true; document: ExtractedDocumentContext }
  | { ok: false; code: 'bad_file' | 'too_large' | 'empty' };

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset]! | (buf[offset + 1]! << 8);
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (buf[offset]! | (buf[offset + 1]! << 8) | (buf[offset + 2]! << 16) | (buf[offset + 3]! << 24)) >>> 0;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function wordXmlToPlainText(xml: string): string {
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:br\b[^>]*\/?>/g, '\n')
    .replace(/<w:tab\b[^>]*\/?>/g, '\t')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAKER_AI_MAX_DOC_CHARS);
}

function findZipEntryBytes(zipBytes: Uint8Array, targetEntryName: string): Uint8Array | null {
  const decoder = new TextDecoder('utf-8');
  const minEocd = Math.max(0, zipBytes.byteLength - 65_558);

  // 1. Prefer Central Directory (handles Data Descriptor bit 3 streaming ZIPs).
  for (let i = zipBytes.byteLength - 22; i >= minEocd; i--) {
    if (
      zipBytes[i] === 0x50 &&
      zipBytes[i + 1] === 0x4b &&
      zipBytes[i + 2] === 0x05 &&
      zipBytes[i + 3] === 0x06
    ) {
      const cdOffset = readUint32LE(zipBytes, i + 16);
      const totalEntries = readUint16LE(zipBytes, i + 10);
      let cursor = cdOffset;
      for (let e = 0; e < totalEntries && cursor + 46 <= zipBytes.byteLength; e++) {
        if (readUint32LE(zipBytes, cursor) !== 0x02014b50) break;
        const method = readUint16LE(zipBytes, cursor + 10);
        const compressedSize = readUint32LE(zipBytes, cursor + 20);
        const nameLen = readUint16LE(zipBytes, cursor + 28);
        const extraLen = readUint16LE(zipBytes, cursor + 30);
        const commentLen = readUint16LE(zipBytes, cursor + 32);
        const lfhOffset = readUint32LE(zipBytes, cursor + 42);
        const nameStart = cursor + 46;
        const entryName = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
        cursor = nameStart + nameLen + extraLen + commentLen;

        if (entryName !== targetEntryName) continue;
        if (lfhOffset + 30 > zipBytes.byteLength || readUint32LE(zipBytes, lfhOffset) !== 0x04034b50) {
          return null;
        }
        const lfhNameLen = readUint16LE(zipBytes, lfhOffset + 26);
        const lfhExtraLen = readUint16LE(zipBytes, lfhOffset + 28);
        const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > zipBytes.byteLength) return null;
        const slice = zipBytes.subarray(dataStart, dataEnd);
        if (method === 0) return slice;
        if (method === 8) {
          const inflated = inflateRawSync(slice, { maxOutputLength: MAX_DOCX_XML_INFLATED_BYTES });
          return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
        }
        return null;
      }
      break;
    }
  }

  // 2. Fallback scan of sequential Local File Headers when EOCD is missing.
  let offset = 0;
  while (offset + 30 <= zipBytes.byteLength) {
    if (readUint32LE(zipBytes, offset) !== 0x04034b50) break;
    const method = readUint16LE(zipBytes, offset + 8);
    const compressedSize = readUint32LE(zipBytes, offset + 18);
    const nameLen = readUint16LE(zipBytes, offset + 26);
    const extraLen = readUint16LE(zipBytes, offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart + compressedSize > zipBytes.byteLength) break;
    const entryName = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    if (entryName === targetEntryName) {
      const slice = zipBytes.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return slice;
      if (method === 8) {
        const inflated = inflateRawSync(slice, { maxOutputLength: MAX_DOCX_XML_INFLATED_BYTES });
        return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
      }
      return null;
    }
    if (compressedSize === 0) break;
    offset = dataStart + compressedSize;
  }

  return null;
}

/** Extracts plain text from `.docx` bytes (`word/document.xml`). */
export function extractDocxText(zipBytes: Uint8Array): string {
  const xmlBytes = findZipEntryBytes(zipBytes, 'word/document.xml');
  if (!xmlBytes) return '';
  const xml = new TextDecoder('utf-8').decode(xmlBytes);
  return wordXmlToPlainText(xml);
}

/** Detects `.pdf`, `.docx`, or plain text document context for Format Copilot chat. */
export function extractDocumentContext(input: {
  name: string;
  mime?: string;
  bytes: Uint8Array;
}): ExtractDocumentResult {
  const name = (input.name || 'document').trim().slice(0, 160) || 'document';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const mime = (input.mime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const bytes = input.bytes;
  if (bytes.byteLength === 0) return { ok: false, code: 'empty' };

  const isPdf = mime === PDF_MIME || ext === 'pdf';
  if (isPdf) {
    if (bytes.byteLength > MAKER_AI_MAX_PDF_BYTES) return { ok: false, code: 'too_large' };
    const head = new TextDecoder('ascii').decode(bytes.subarray(0, 5));
    if (head !== '%PDF-') return { ok: false, code: 'bad_file' };
    return {
      ok: true,
      document: {
        name,
        kind: 'pdf',
        mime: PDF_MIME,
        base64: Buffer.from(bytes).toString('base64'),
      },
    };
  }

  const isDocx = mime === DOCX_MIME || ext === 'docx';
  if (isDocx) {
    if (bytes.byteLength > MAKER_AI_MAX_DOCX_BYTES) return { ok: false, code: 'too_large' };
    if (bytes.byteLength < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return { ok: false, code: 'bad_file' };
    }
    try {
      const textContent = extractDocxText(bytes);
      if (!textContent) return { ok: false, code: 'empty' };
      return {
        ok: true,
        document: {
          name,
          kind: 'docx',
          mime: DOCX_MIME,
          textContent,
        },
      };
    } catch {
      return { ok: false, code: 'bad_file' };
    }
  }

  const isText =
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    ext === 'txt' ||
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'json' ||
    ext === 'csv';
  if (isText) {
    if (bytes.byteLength > MAKER_AI_MAX_TEXT_BYTES) return { ok: false, code: 'too_large' };
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
    if (!decoded) return { ok: false, code: 'empty' };
    return {
      ok: true,
      document: {
        name,
        kind: 'text',
        mime: mime || 'text/plain',
        textContent: decoded.slice(0, MAKER_AI_MAX_DOC_CHARS),
      },
    };
  }

  return { ok: false, code: 'bad_file' };
}
