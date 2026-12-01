"use client";
/**
 * Dedicated `브랜드 에셋` tab inside the studio `LibraryRail`:
 * surfaces org-wide recurring official brand assets (logos, fixed models, products, styles, places)
 * across every project, supports 1-click/drag attach, direct role-tagged upload, and quick delete.
 */
import { useRef, useState } from "react";
import { STUDIO_UPLOAD_MIMES, type BrandMaterialRole, type StudioAssetView } from "@/lib/brand-studio/contracts";
import { AssetDialog } from "./asset-dialog";
import { RailIcon } from "./icons";
import { RailMenu, Thumb, type RailKit } from "./parts";
import { BRAND_ASSET_ROLE_ORDER, fill, filterBrandAssets, itemOfAsset } from "./text";

const ACCEPT = Object.values(STUDIO_UPLOAD_MIMES).flat().join(",");

export interface BrandAssetsTabProps {
  kit: RailKit;
  organizationId: string;
  assets: readonly StudioAssetView[];
  notice: string | null;
  uploading: readonly string[];
  searchId: string;
  dropActive: boolean;
  onFiles(files: File[], role: BrandMaterialRole): void;
  onUpdate(assetId: string, patch: { name?: string; role?: StudioAssetView["role"]; tags?: string[] }): Promise<unknown>;
  onDelete(assetId: string): Promise<unknown>;
}

export function BrandAssetsTab({
  kit,
  organizationId,
  assets,
  notice,
  uploading,
  searchId,
  dropActive,
  onFiles,
  onUpdate,
  onDelete,
}: BrandAssetsTabProps) {
  const { copy, canCreate } = kit;
  const u = copy.uploads;
  const b = copy.brandAssets;
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<BrandMaterialRole | "all">("all");
  const [uploadRole, setUploadRole] = useState<BrandMaterialRole>("logo");
  const [editing, setEditing] = useState<{ asset: StudioAssetView; confirmDelete: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const allBrandAssets = filterBrandAssets(assets, "", "all");
  const shown = filterBrandAssets(assets, query, role);
  const effectiveUploadRole: BrandMaterialRole = role === "all" ? uploadRole : role;

  return (
    <section
      className="bsr-uploads"
      data-library-brand-assets-tab=""
      onDrop={(event) => {
        if (!canCreate || !event.dataTransfer.files.length) return;
        event.preventDefault();
        onFiles(Array.from(event.dataTransfer.files), effectiveUploadRole);
      }}
    >
      <p className="bsr-muted">{b.desc}</p>

      {canCreate && (
        <div className="bsr-brand-upload">
          <div className="bsr-brand-upload-head">
            <span className="bsr-brand-upload-label">{b.uploadRoleLabel}</span>
            <button
              type="button"
              className="bsr-btn"
              data-variant="soft"
              onClick={() => input.current?.click()}
              data-studio-brand-asset-upload=""
            >
              <RailIcon name="upload" />
              {`${u.upload} · ${copy.roles[effectiveUploadRole]}`}
            </button>
          </div>
          {role === "all" && (
            <div className="bsr-filter" role="group" aria-label={b.uploadRoleLabel}>
              {BRAND_ASSET_ROLE_ORDER.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="bsr-chip"
                  data-selected={uploadRole === value ? "" : undefined}
                  aria-pressed={uploadRole === value}
                  data-library-brand-upload-role={value}
                  onClick={() => setUploadRole(value)}
                >
                  {copy.roles[value]}
                </button>
              ))}
            </div>
          )}
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) onFiles(files, effectiveUploadRole);
            }}
          />
          {dropActive && <p className="bsr-muted">{u.drop}</p>}
        </div>
      )}

      {uploading.length > 0 && (
        <div className="bsr-progress" role="status" data-library-uploading>
          <p>{fill(u.uploading, { n: uploading.length })}</p>
          <ul>
            {uploading.map((name, i) => (
              <li key={`${i}:${name}`}>
                <span className="bsr-progress-name">{name}</span>
                <span className="bsr-progress-bar" aria-hidden="true" />
              </li>
            ))}
          </ul>
        </div>
      )}

      {notice && (
        <p className="bsr-alert" role="alert">
          {notice}
        </p>
      )}

      <div className="bsr-search">
        <label className="bsr-sr" htmlFor={`${searchId}-brand`}>
          {u.search}
        </label>
        <RailIcon name="search" />
        <input
          id={`${searchId}-brand`}
          type="search"
          className="bsr-field"
          value={query}
          placeholder={u.searchPlaceholder}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="bsr-filter" role="group" aria-label={u.roleFilter}>
        {(["all", ...BRAND_ASSET_ROLE_ORDER] as const).map((value) => (
          <button
            key={value}
            type="button"
            className="bsr-chip"
            data-selected={role === value ? "" : undefined}
            aria-pressed={role === value}
            data-library-brand-role={value}
            onClick={() => {
              setRole(value);
              if (value !== "all") setUploadRole(value);
            }}
          >
            {value === "all" ? u.all : copy.roles[value]}
          </button>
        ))}
      </div>

      {!allBrandAssets.length ? (
        <p className="bsr-empty" data-library-empty="brand_assets">
          {canCreate ? b.empty : b.emptyReadOnly}
        </p>
      ) : !shown.length ? (
        <p className="bsr-empty">{u.noMatch}</p>
      ) : (
        <ul className="bsr-grid" data-library-brand-assets="">
          {shown.map((asset) => {
            const item = itemOfAsset(asset);
            const menuKey = `brand:${asset.id}`;
            const items = [
              ...(kit.editItems?.(item) ?? []),
              ...(canCreate ? [{ key: "edit", label: u.edit, run: () => setEditing({ asset, confirmDelete: false }) }] : []),
              ...kit.fileItems(item),
              ...(canCreate
                ? [
                    {
                      key: "delete",
                      label: u.delete,
                      tone: "danger" as const,
                      run: () => setEditing({ asset, confirmDelete: true }),
                    },
                  ]
                : []),
            ];
            return (
              <Thumb
                key={asset.id}
                item={item}
                copy={copy}
                draggable={canCreate}
                attachOnPress={kit.attachOnPress}
                contain={asset.role === "logo"}
                onAttach={kit.onAttach}
                onView={kit.onView}
                label={asset.role ? copy.roles[asset.role] : null}
                actions={[kit.likeAction(item)]}
                menu={
                  items.length > 0 && (
                    <RailMenu
                      open={kit.menu === menuKey}
                      label={fill(u.more, { name: asset.name })}
                      items={items}
                      onToggle={(next) => kit.setMenu(next ? menuKey : null)}
                    />
                  )
                }
              />
            );
          })}
        </ul>
      )}

      <a
        className="bsr-all-link"
        href={`/brand/library?organizationId=${encodeURIComponent(organizationId)}&tab=brand_materials`}
        data-library-brand-manage=""
      >
        <span>{b.manage}</span>
        <span aria-hidden="true">→</span>
      </a>

      {editing && (
        <AssetDialog
          key={`${editing.asset.id}:${editing.confirmDelete ? "del" : "edit"}`}
          asset={editing.asset}
          copy={copy}
          initialConfirmDelete={editing.confirmDelete}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onClose={() => setEditing(null)}
          returnFocus={() => document.querySelector<HTMLElement>(`[data-library-brand-assets] [data-library-item="a:${editing.asset.id}"] .bsr-thumb-main`)}
        />
      )}
    </section>
  );
}
