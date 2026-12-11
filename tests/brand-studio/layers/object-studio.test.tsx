import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { planExport } from '@/components/brand-studio/layers/export';
import { createPatchLayer, emptyDoc, setBaseHidden } from '@/components/brand-studio/layers/model';
import { ObjectStudioPanel } from '@/components/brand-studio/layers/object-panel';
import {
  findOpaqueBounds,
  maskHasStrokes,
  nearestGeminiAspect,
  objectLayerName,
  objectOpCredits,
  parseCsvLabels,
  renderBinaryMaskBlob,
  trimTransparentLayer,
  type OffscreenCanvasLike,
} from '@/components/brand-studio/layers/object-studio';

interface MockSurface extends OffscreenCanvasLike {
  _rgba: Uint8ClampedArray;
}

function makeMockCanvas(width: number, height: number, seed?: Uint8ClampedArray): MockSurface {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const rgba = seed ? new Uint8ClampedArray(seed) : new Uint8ClampedArray(w * h * 4);
  const surface: MockSurface = {
    width: w,
    height: h,
    _rgba: rgba,
    getContext() {
      return {
        clearRect(rx: number, ry: number, rw: number, rh: number) {
          const x0 = Math.max(0, Math.floor(rx));
          const y0 = Math.max(0, Math.floor(ry));
          const x1 = Math.min(w, Math.ceil(rx + rw));
          const y1 = Math.min(h, Math.ceil(ry + rh));
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * w + x) * 4;
              rgba[i] = 0;
              rgba[i + 1] = 0;
              rgba[i + 2] = 0;
              rgba[i + 3] = 0;
            }
          }
        },
        drawImage(src: unknown, dx: number, dy: number, dw?: number, dh?: number) {
          const s = src as MockSurface;
          const tw = Math.round(dw ?? s.width);
          const th = Math.round(dh ?? s.height);
          for (let y = 0; y < th; y++) {
            const dstY = Math.round(dy) + y;
            if (dstY < 0 || dstY >= h) continue;
            const srcY = Math.min(s.height - 1, Math.floor((y * s.height) / Math.max(1, th)));
            for (let x = 0; x < tw; x++) {
              const dstX = Math.round(dx) + x;
              if (dstX < 0 || dstX >= w) continue;
              const srcX = Math.min(s.width - 1, Math.floor((x * s.width) / Math.max(1, tw)));
              const si = (srcY * s.width + srcX) * 4;
              const di = (dstY * w + dstX) * 4;
              rgba[di] = s._rgba[si]!;
              rgba[di + 1] = s._rgba[si + 1]!;
              rgba[di + 2] = s._rgba[si + 2]!;
              rgba[di + 3] = s._rgba[si + 3]!;
            }
          }
        },
        getImageData(_sx: number, _sy: number, sw: number, sh: number) {
          return { width: sw, height: sh, data: new Uint8ClampedArray(rgba) } as ImageData;
        },
        putImageData(imgData: ImageData) {
          rgba.set(imgData.data);
        },
      } as unknown as CanvasRenderingContext2D;
    },
    toDataURL(type = 'image/png') {
      return `data:${type};base64,${Buffer.from(rgba).toString('base64')}`;
    },
    toBlob(callback, type = 'image/png') {
      callback(new Blob([rgba], { type }));
    },
  };
  return surface;
}

describe('Object Studio client helpers', () => {
  it('picks nearest Gemini aspect, parses CSV labels, and names decomposed layers cleanly', () => {
    expect(nearestGeminiAspect(1080, 1920)).toBe('9:16');
    expect(nearestGeminiAspect(1080, 1350)).toBe('4:5');
    expect(nearestGeminiAspect(1000, 1000)).toBe('1:1');

    expect(parseCsvLabels(' sneaker, watch , bottle，hat\nbag, scarf, glasses ', 6)).toEqual([
      'sneaker',
      'watch',
      'bottle',
      'hat',
      'bag',
      'scarf',
    ]);

    const names = { plate: '배경', object: '물체', maskEdit: '물체 수정', relight: '자연스럽게' };
    expect(objectLayerName('decompose', 0, names)).toBe('배경');
    expect(objectLayerName('decompose', 2, names)).toBe('물체 2');
    expect(objectLayerName('extract', 0, names, ['운동화', '시계'])).toBe('운동화');
    expect(objectOpCredits({ op: 'decompose', count: 4 })).toBeGreaterThan(0);
  });

  it('finds opaque bounds and trims transparent full-canvas cutout to its tight box at original offset', async () => {
    const src = makeMockCanvas(200, 100);
    // Paint an opaque object inside x=[60..109], y=[30..49].
    for (let y = 30; y < 50; y++) {
      for (let x = 60; x < 110; x++) {
        const i = (y * 200 + x) * 4;
        src._rgba[i] = 56;
        src._rgba[i + 1] = 117;
        src._rgba[i + 2] = 197;
        src._rgba[i + 3] = 255;
      }
    }

    expect(findOpaqueBounds(src._rgba, 200, 100, { pad: 2 })).toEqual({
      left: 58,
      top: 28,
      right: 112,
      bottom: 52,
    });

    const trimmed = await trimTransparentLayer(
      src as unknown as CanvasImageSource,
      { x: 100, y: 50, w: 200, h: 100 },
      (w, h) => makeMockCanvas(w, h),
    );
    expect(trimmed).not.toBeNull();
    expect(trimmed!.url).toMatch(/^data:image\/png;base64,/);
    expect(trimmed!.box).toEqual({
      x: 156,
      y: 76,
      w: 58,
      h: 28,
    });

    const empty = makeMockCanvas(64, 64);
    expect(
      await trimTransparentLayer(empty as unknown as CanvasImageSource, { x: 0, y: 0, w: 64, h: 64 }, (w, h) =>
        makeMockCanvas(w, h),
      ),
    ).toBeNull();
  });

  it('converts drawn brush strokes to binary #FFFFFF / #000000 PNG Blob and omits base op when baseHidden is true', async () => {
    const emptyMask = makeMockCanvas(20, 20);
    expect(maskHasStrokes(emptyMask)).toBe(false);
    expect(await renderBinaryMaskBlob(emptyMask, 20, 20, (w, h) => makeMockCanvas(w, h))).toBeNull();

    const mask = makeMockCanvas(20, 20);
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        const i = (y * 20 + x) * 4;
        mask._rgba[i] = 56;
        mask._rgba[i + 1] = 117;
        mask._rgba[i + 2] = 197;
        mask._rgba[i + 3] = 200;
      }
    }
    expect(maskHasStrokes(mask)).toBe(true);

    let captured!: MockSurface;
    const blob = await renderBinaryMaskBlob(mask, 20, 20, (w, h) => {
      captured = makeMockCanvas(w, h);
      return captured;
    });
    expect(blob).not.toBeNull();
    // Inside brush region: #FFFFFF (255,255,255,255).
    const hit = (5 * 20 + 5) * 4;
    expect([...captured._rgba.slice(hit, hit + 4)]).toEqual([255, 255, 255, 255]);
    // Outside brush region: #000000 (0,0,0,255).
    const miss = (0 * 20 + 0) * 4;
    expect([...captured._rgba.slice(miss, miss + 4)]).toEqual([0, 0, 0, 255]);

    // When decomposed with baseHidden: true, planExport keeps bottom-to-top paint order so clean plate occludes original base beneath moved cutouts.
    const doc = setBaseHidden(emptyDoc(400, 400), true);
    const plate = createPatchLayer(doc, { url: 'https://m/plate.png', box: { x: 0, y: 0, w: 400, h: 400 }, name: '배경' });
    const cutout = createPatchLayer(doc, { url: 'https://m/cutout.png', box: { x: 50, y: 60, w: 120, h: 120 }, name: '물체 1' });
    const withLayers = { ...doc, layers: [plate, cutout] };
    const plan = planExport(withLayers, { url: 'https://m/orig.png', width: 400, height: 400, name: 'orig' }, () => (t) => t.length * 10);
    expect(plan.ops.map((o) => (o.kind === 'image' ? o.url : o.kind))).toEqual([
      'https://m/orig.png',
      'https://m/plate.png',
      'https://m/cutout.png',
    ]);
  });

  it('renders ObjectStudioPanel cleanly in ko and en with no provider jargon', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).studioLayers;
      for (const tab of ['decompose', 'edit'] as const) {
        const html = renderToStaticMarkup(
          <ObjectStudioPanel
            copy={copy}
            locale={locale}
            tab={tab}
            onTab={() => {}}
            tool={tab === 'edit' ? 'objectMask' : 'move'}
            onTool={() => {}}
            hasMask={tab === 'edit'}
            canMaskFromLayer
            onMaskFromLayer={() => {}}
            onClearMask={() => {}}
            onUploadRefs={async () => []}
            resolveRef={() => null}
            pickableItems={[]}
            layerCount={3}
            baseHidden
            busyOp={null}
            errorNote={null}
            onClearError={() => {}}
            onNotice={() => {}}
            onRunDecompose={() => {}}
            onRunExtract={() => {}}
            onRunRelight={() => {}}
            onRunMaskedEdit={() => {}}
          />,
        );
        expect(html).toContain('data-layers-object');
        expect(html).not.toMatch(/sunra|\bfal\b|mask_url|post_calculated|gemini|recipe/i);
      }
    }
  });
});
