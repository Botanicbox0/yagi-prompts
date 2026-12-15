import sharp from 'sharp';
import type { PetGender } from '@/lib/identity/pet-service';

/**
 * Built-in default sample pet profile for Maker Test Renders (`action: 'test'` on `cast='pet'`).
 * Unblocks `cast_test_unavailable` when a maker tests a pet recipe before uploading their own pet
 * into `identity_pets`. Generates a valid deterministic 128x128 RGB PNG on the fly (zero external
 * network or disk dependencies).
 */
export const SAMPLE_TEST_PET = {
  name: '보리',
  nameEn: 'Coco',
  gender: 'female' as PetGender,
  mime: 'image/png' as const,
};

let cachedPng: Uint8Array | null = null;

export async function sampleTestPetPngBytes(): Promise<Uint8Array> {
  if (cachedPng) return cachedPng;
  const buf = await sharp({
    create: {
      width: 128,
      height: 128,
      channels: 3,
      background: { r: 234, g: 186, b: 128 },
    },
  })
    .png()
    .toBuffer();
  cachedPng = new Uint8Array(buf);
  return cachedPng;
}
