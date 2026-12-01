import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryRail } from '@/components/brand-studio/rail';
import {
  BRAND_ASSET_ROLE_ORDER,
  RAIL_TABS_WITH_BRAND,
  filterBrandAssets,
  readRailPrefs,
  tabLabel,
} from '@/components/brand-studio/rail/text';
import type { StudioLibrary } from '@/components/brand-studio/seams';
import type { StudioAssetView } from '@/lib/brand-studio/contracts';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';
import { ORG, asset, id } from '../ui/fixtures';

function stubLibrary(): StudioLibrary {
  return {
    ready: true,
    folders: [],
    liked: new Set(),
    likedItems: [],
    folderItems: () => null,
    openFolder: () => {},
    toggleLike: async () => true,
    createFolder: async () => null,
    renameFolder: async () => true,
    deleteFolder: async () => true,
    addToFolder: async () => true,
    removeFromFolder: async () => true,
  };
}

let mounted: MountedDom | null = null;
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
});

describe('LibraryRail brand assets tab & helpers', () => {
  it('filters org-wide official brand assets strictly (excluding project-filed and non-brand roles) and sorts by role order', () => {
    const placeOld = asset(1, { role: 'place', name: 'Cafe interior', createdAt: '2026-11-01T00:00:00Z' });
    const person = asset(2, { role: 'person', name: 'Model Sera', createdAt: '2026-11-05T00:00:00Z' });
    const logoOld = asset(3, { role: 'logo', name: 'Old wordmark', createdAt: '2026-11-02T00:00:00Z' });
    const logoNew = asset(4, { role: 'logo', name: 'Primary logo', createdAt: '2026-11-10T00:00:00Z' });
    const product = asset(5, { role: 'product', name: 'Serum bottle', createdAt: '2026-11-06T00:00:00Z' });
    const style = asset(6, { role: 'style', name: 'Editorial lighting', createdAt: '2026-11-04T00:00:00Z' });
    const filedLogo = asset(7, { role: 'logo', name: 'Project-only logo', brandProjectId: id(0x99) });
    const otherRole = asset(8, { role: 'other', name: 'Misc upload' });
    const noRole = asset(9, { role: null, name: 'Unassigned upload' });

    expect(BRAND_ASSET_ROLE_ORDER).toEqual(['logo', 'person', 'product', 'style', 'place']);
    const sorted = filterBrandAssets([placeOld, person, logoOld, logoNew, product, style, filedLogo, otherRole, noRole], '', 'all');
    expect(sorted.map((a) => a.id)).toEqual([
      logoNew.id,
      logoOld.id,
      person.id,
      product.id,
      style.id,
      placeOld.id,
    ]);
    expect(filterBrandAssets(sorted, 'serum', 'all').map((a) => a.id)).toEqual([product.id]);
    expect(filterBrandAssets(sorted, '', 'person').map((a) => a.id)).toEqual([person.id]);
  });

  it('maps rail tab labels cleanly in ko/en and preserves brand_assets in RAIL_TABS_WITH_BRAND', () => {
    const ko = getDictionary('ko').studioLibrary;
    const en = getDictionary('en').studioLibrary;
    expect(tabLabel(ko, 'brand_assets')).toBe('브랜드 에셋');
    expect(tabLabel(en, 'brand_assets')).toBe('Brand assets');
    expect(readRailPrefs('{"collapsed":false,"tab":"brand_assets"}', RAIL_TABS_WITH_BRAND)).toEqual({
      collapsed: false,
      tab: 'brand_assets',
    });
  });

  it('renders 4 tabs when showBrandAssetsTab=true, renders contain on logos, uploads with selected role, and deletes via AssetDialog', async () => {
    const ko = getDictionary('ko').studioLibrary;
    const logoAsset = asset(10, { role: 'logo', name: 'Brand Wordmark', width: 1200, height: 300 });
    const personAsset = asset(11, { role: 'person', name: 'Model Hana', width: 800, height: 1000 });
    const assets: StudioAssetView[] = [logoAsset, personAsset];
    const onDelete = vi.fn(async () => ({ ok: true as const }));
    const onBrandAssetFiles = vi.fn();

    mounted = await mountDom(
      <LibraryRail
        id="rail-dialog"
        locale="ko"
        copy={ko}
        organizationId={ORG}
        open={true}
        showBrandAssetsTab={true}
        initialTab="brand_assets"
        assets={assets}
        outputOf={() => null}
        uploading={[]}
        notice={null}
        searchId="rail-test"
        canCreate={true}
        attachOnPress={true}
        library={stubLibrary()}
        onFiles={vi.fn()}
        onBrandAssetFiles={onBrandAssetFiles}
        onAttach={vi.fn()}
        onView={vi.fn()}
        onUpdate={vi.fn(async () => ({ ok: true }))}
        onDelete={onDelete}
        onClose={vi.fn()}
      />,
    );
    await flush();

    // 4 tabs in exact order without omitting any.
    const tabButtons = mounted.queryAll('[data-library-tab-button]');
    expect(tabButtons.map((el) => el.getAttribute('data-library-tab-button'))).toEqual([
      'brand_assets',
      'folders',
      'liked',
      'uploads',
    ]);
    expect(tabButtons.map((el) => el.textContent?.trim())).toEqual(['브랜드 에셋', '폴더', '좋아요', '업로드']);

    // Uncropped logo thumbnail (`data-contain=""`) and manage link to `?tab=brand_materials`.
    const logoItem = mounted.query(`[data-library-item="a:${logoAsset.id}"]`);
    expect(logoItem).not.toBeNull();
    expect(logoItem!.querySelector('[data-contain]')).not.toBeNull();
    const manageLink = mounted.query('[data-library-brand-manage]');
    expect(manageLink?.getAttribute('href')).toBe(`/brand/library?organizationId=${ORG}&tab=brand_materials`);

    // Filter to `product`, then check upload button carries the chosen role label (`올리기 · 제품`).
    await mounted.click('[data-library-brand-role="product"]');
    await flush();
    expect(mounted.query('[data-studio-brand-asset-upload]')?.textContent).toContain(ko.roles.product);

    // Clear filter back to `all`, open `...` menu on logo, click `지우기` -> AssetDialog opens in delete confirmation -> confirm deletes.
    await mounted.click('[data-library-brand-role="all"]');
    await flush();
    const freshLogoItem = mounted.query(`[data-library-item="a:${logoAsset.id}"]`);
    expect(freshLogoItem).not.toBeNull();
    const kebab = Array.from(freshLogoItem!.querySelectorAll('button')).find((b) => b.getAttribute('aria-haspopup') === 'menu');
    expect(kebab).toBeDefined();
    await mounted.click(kebab!);
    await flush();

    const deleteMenuBtn = mounted.queryAll('[role="menuitem"]').find((b) => b.textContent?.includes(ko.uploads.delete));
    expect(deleteMenuBtn).toBeDefined();
    await mounted.click(deleteMenuBtn!);
    await flush();

    const dialog = mounted.query('dialog');
    expect(dialog?.textContent).toContain(ko.uploads.deleteConfirm);
    const deleteConfirmBtn = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === ko.uploads.deleteYes,
    );
    expect(deleteConfirmBtn).toBeDefined();
    await mounted.click(deleteConfirmBtn!);
    await flush();
    expect(onDelete).toHaveBeenCalledWith(logoAsset.id);
  });
});
