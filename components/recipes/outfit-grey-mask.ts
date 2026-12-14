'use client';

/**
 * Masks the reference model's face and hair band in solid neutral grey (`#808080`)
 * right in the browser before uploading a direct outfit photo. Keeping pixel dimensions
 * intact while filling the centered upper portrait band (`x: 18%..82%`, `y: 0..topPercent%`)
 * prevents duplicate faces or hairstyles from leaking into HappyWan / Seedance video steps
 * without incurring an image-generation pass.
 */
export async function maskOutfitFaceHairGreyInBrowser(
  file: File,
  topPercent = 32,
): Promise<File> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }
  const safeTopPercent = Math.min(55, Math.max(15, Math.round(topPercent)));

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('outfit_image_decode_failed'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return file;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);

    const bandHeight = Math.max(1, Math.round((height * safeTopPercent) / 100));
    const maskLeft = Math.round(width * 0.18);
    const maskWidth = Math.max(1, Math.round(width * 0.64));

    ctx.fillStyle = '#808080';
    ctx.fillRect(maskLeft, 0, maskWidth, bandHeight);

    const outMime = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, outMime, 0.92);
    });
    if (!blob) return file;

    const stem = file.name.replace(/\.[^.]+$/, '') || 'outfit';
    const ext = outMime === 'image/png' ? 'png' : outMime === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], `${stem}-masked.${ext}`, {
      type: outMime,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
