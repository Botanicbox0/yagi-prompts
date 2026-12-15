export const CUSTOM_AUDIO_MAX_BYTES = 15 * 1024 * 1024;

export type CustomAudioMime = 'audio/mpeg' | 'audio/wav' | 'audio/mp4';
export type CustomAudioExt = 'mp3' | 'wav' | 'm4a';

export interface CustomAudioInput {
  bytes: Uint8Array;
  mime?: string;
}

export interface CleanedCustomAudio {
  bytes: Uint8Array;
  mime: CustomAudioMime;
  ext: CustomAudioExt;
}

function isMp3Header(b: Uint8Array): boolean {
  if (b.length < 4) return false;
  // ID3v2 header ("ID3")
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true;
  // Raw MPEG Audio Frame Sync (11 sync bits set: 0xFF followed by 0xE0..0xFF, valid layer != 00)
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) !== 0) return true;
  return false;
}

function isWavHeader(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  // "RIFF" ... "WAVE"
  return (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x41 &&
    b[10] === 0x56 &&
    b[11] === 0x45
  );
}

function isM4aHeader(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  // ISO BMFF "ftyp" box at byte offset 4
  return b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
}

/**
 * Validates customer-uploaded custom audio (`slot_audio_ref`) by inspecting authentic container
 * magic bytes (never trusting MIME headers alone) and enforcing the 15 MB ceiling.
 */
export function cleanCustomAudio(input: CustomAudioInput): CleanedCustomAudio {
  const bytes = input.bytes;
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > CUSTOM_AUDIO_MAX_BYTES) {
    throw new Error('bad_custom_audio');
  }
  if (isMp3Header(bytes)) {
    return { bytes, mime: 'audio/mpeg', ext: 'mp3' };
  }
  if (isWavHeader(bytes)) {
    return { bytes, mime: 'audio/wav', ext: 'wav' };
  }
  if (isM4aHeader(bytes)) {
    return { bytes, mime: 'audio/mp4', ext: 'm4a' };
  }
  throw new Error('bad_custom_audio');
}

export function customAudioKey(renderId: string, ext: CustomAudioExt): string {
  return `${renderId}/slot-audio_ref.${ext}`;
}

export async function extractFormCustomAudio(form: FormData): Promise<CustomAudioInput | null> {
  const raw = form.get('slot_audio_ref');
  if (!(raw instanceof File) || raw.size <= 0) return null;
  return {
    bytes: new Uint8Array(await raw.arrayBuffer()),
    mime: raw.type || undefined,
  };
}
