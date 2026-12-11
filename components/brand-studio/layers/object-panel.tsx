"use client";
/**
 * Nano Banana 3 Object Studio panel inside LayerEditor:
 *   - Tab 1 ("decompose"): auto-split scene into editable background + transparent object layers (3-6),
 *     extract specific named objects (1-6), and harmonize scene lighting/shadows after moving objects.
 *   - Tab 2 ("edit"): paint a direct object mask or turn a placed layer silhouette into a mask,
 *     attach up to 13 optional references, and edit only the masked object at 1K or 2K.
 */
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent,
} from "react";
import { extractClipboardImages, prepareClipboardUploadFiles } from "@/lib/brand-studio/clipboard-image";
import { STUDIO_LIMITS, STUDIO_UPLOAD_MIMES, type StudioObjectOp } from "@/lib/brand-studio/contracts";
import { REF_DRAG_TYPE, acceptsDrag, decodeRefDrag, type RefSource, type TrayItem } from "../refs";
import { LayerIcon } from "./icons";
import type { LayerTool } from "./model";
import { objectOpCredits, parseCsvLabels } from "./object-studio";
import { fill, type LayersCopy } from "./panels";

const LAYER_COUNTS = [3, 4, 5, 6] as const;
const MAX_EXTRACT_OBJECTS = 6;
const MAX_OBJECT_REFS = STUDIO_LIMITS.referencesMax;

export interface ObjectStudioPanelProps {
  copy: LayersCopy;
  locale: "ko" | "en";
  tab: "decompose" | "edit";
  onTab(next: "decompose" | "edit"): void;
  tool: LayerTool;
  onTool(tool: LayerTool): void;
  hasMask: boolean;
  canMaskFromLayer: boolean;
  onMaskFromLayer(): void;
  onClearMask(): void;
  onUploadRefs(files: File[]): Promise<TrayItem[]>;
  resolveRef(ref: RefSource): TrayItem | null;
  pickableItems: TrayItem[];
  layerCount: number;
  baseHidden: boolean;
  busyOp: StudioObjectOp | null;
  errorNote: string | null;
  onClearError(): void;
  onNotice(msg: string): void;
  onRunDecompose(numLayers: number): void;
  onRunExtract(objects: string[]): void;
  onRunRelight(resolution: "1K" | "2K"): void;
  onRunMaskedEdit(input: {
    prompt: string;
    resolution: "1K" | "2K";
    references: TrayItem[];
  }): void;
}

export function ObjectStudioPanel(props: ObjectStudioPanelProps) {
  const { copy, locale, tab, busyOp } = props;
  const o = copy.object;
  const id = useId();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [numLayers, setNumLayers] = useState<number>(4);
  const [extractInput, setExtractInput] = useState("");
  const [relightRes, setRelightRes] = useState<"1K" | "2K">("1K");
  const [editPrompt, setEditPrompt] = useState("");
  const [editRes, setEditRes] = useState<"1K" | "2K">("1K");
  const [references, setReferences] = useState<TrayItem[]>([]);
  const [uploadingRefs, setUploadingRefs] = useState(false);
  const [dropActive, setDropActive] = useState(false);

  const numLocale = locale === "ko" ? "ko-KR" : "en-US";
  const formatCredits = (n: number) => fill(o.credits, { n: n.toLocaleString(numLocale) });

  const parsedObjects = useMemo(() => parseCsvLabels(extractInput, MAX_EXTRACT_OBJECTS), [extractInput]);
  const fullRefs = references.length >= MAX_OBJECT_REFS;
  const availableQuickRefs = useMemo(
    () => props.pickableItems.filter((item) => item.kind === "image" && !references.some((r) => r.key === item.key)).slice(0, 6),
    [props.pickableItems, references],
  );

  const addRefItem = useCallback(
    (item: TrayItem | null) => {
      if (!item || item.kind !== "image" || fullRefs) return;
      setReferences((cur) => (cur.some((x) => x.key === item.key) ? cur : [...cur, item].slice(0, MAX_OBJECT_REFS)));
      props.onClearError();
    },
    [fullRefs, props],
  );

  const ingestRefFiles = useCallback(
    async (rawFiles: File[]) => {
      if (!rawFiles.length || uploadingRefs || fullRefs) return;
      setUploadingRefs(true);
      try {
        const ready = await prepareClipboardUploadFiles(rawFiles);
        const added = await props.onUploadRefs(ready);
        if (!added.length) return;
        setReferences((cur) => {
          const room = Math.max(0, MAX_OBJECT_REFS - cur.length);
          const fresh = added.filter((a) => !cur.some((c) => c.key === a.key)).slice(0, room);
          return [...cur, ...fresh];
        });
        props.onClearError();
        props.onNotice(copy.clipboard.pastedRef);
      } finally {
        setUploadingRefs(false);
      }
    },
    [uploadingRefs, fullRefs, props, copy.clipboard.pastedRef],
  );

  const handlePaste = (event: ReactClipboardEvent) => {
    if (tab !== "edit") return;
    const pasted = extractClipboardImages(event.clipboardData);
    if (!pasted.length) return;
    event.preventDefault();
    event.stopPropagation();
    void ingestRefFiles(pasted);
  };

  const handleDrop = (event: DragEvent) => {
    if (tab !== "edit" || !acceptsDrag(event.dataTransfer?.types)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropActive(false);
    const source = decodeRefDrag(event.dataTransfer.getData(REF_DRAG_TYPE));
    if (source) {
      addRefItem(props.resolveRef(source));
      return;
    }
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length) void ingestRefFiles(files);
  };

  const decomposeCredits = formatCredits(objectOpCredits({ op: "decompose", resolution: "1K", count: numLayers }));
  const extractCredits = formatCredits(objectOpCredits({ op: "extract", resolution: "1K", count: Math.max(1, parsedObjects.length) }));
  const relightCredits = formatCredits(objectOpCredits({ op: "relight", resolution: relightRes }));
  const maskedEditCredits = formatCredits(objectOpCredits({ op: "masked_edit", resolution: editRes }));
  const paintingMask = props.tool === "objectMask";
  const busy = busyOp !== null;

  return (
    <div
      className="bsl-panel-body bsl-object-panel"
      data-layers-object
      data-drop-active={dropActive || undefined}
      onDragOver={(event) => {
        if (tab !== "edit" || !acceptsDrag(event.dataTransfer?.types)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false);
      }}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      <div className="bsl-object-head">
        <h2 className="bsl-panel-title">
          <LayerIcon name="object" />
          <span>{o.title}</span>
        </h2>
      </div>

      <div className="bsl-seg" role="tablist" aria-label={o.title}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "decompose"}
          className="bsl-seg-btn"
          data-object-tab="decompose"
          onClick={() => {
            props.onClearError();
            props.onTab("decompose");
          }}
        >
          {o.tabs.decompose}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "edit"}
          className="bsl-seg-btn"
          data-object-tab="edit"
          onClick={() => {
            props.onClearError();
            props.onTab("edit");
          }}
        >
          {o.tabs.edit}
        </button>
      </div>

      {tab === "decompose" ? (
        <div className="bsl-object-stack">
          <section className="bsl-object-card" aria-labelledby={`${id}-decompose-lbl`}>
            <p id={`${id}-decompose-lbl`} className="bsl-hint">
              {o.decompose.hint}
            </p>
            <div className="bsl-field">
              <span className="bsl-label">{o.decompose.layersLabel}</span>
              <div className="bsl-seg" role="group" aria-label={o.decompose.layersLabel}>
                {LAYER_COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className="bsl-seg-btn bsl-num"
                    aria-checked={numLayers === n}
                    disabled={busy}
                    onClick={() => {
                      props.onClearError();
                      setNumLayers(n);
                    }}
                  >
                    {fill(o.decompose.layersPreset, { n })}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="bsl-btn bsl-object-cta bsl-num"
              data-variant="solid"
              data-layers-object-decompose
              disabled={busy}
              aria-busy={busyOp === "decompose"}
              onClick={() => props.onRunDecompose(numLayers)}
            >
              {busyOp === "decompose" ? o.decompose.running : `${o.decompose.run} · ${decomposeCredits}`}
            </button>
            {props.baseHidden && props.layerCount >= 2 && <p className="bsl-advisory">{o.decompose.doneHint}</p>}
          </section>

          <section className="bsl-object-card" aria-labelledby={`${id}-extract-lbl`}>
            <h3 id={`${id}-extract-lbl`} className="bsl-panel-subtitle">
              {o.extract.title}
            </h3>
            <p className="bsl-hint">{o.extract.hint}</p>
            <input
              type="text"
              className="bsl-input"
              value={extractInput}
              placeholder={o.extract.placeholder}
              disabled={busy}
              aria-label={o.extract.title}
              data-layers-object-extract-input
              onChange={(event) => {
                props.onClearError();
                setExtractInput(event.target.value);
              }}
            />
            {parsedObjects.length > 0 && (
              <div className="bsl-object-chips" aria-live="polite">
                {parsedObjects.map((name, idx) => (
                  <span key={`${name}-${idx}`} className="bsl-count">
                    {name}
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              className="bsl-btn bsl-object-cta bsl-num"
              data-variant="soft"
              data-layers-object-extract
              disabled={busy || parsedObjects.length === 0}
              aria-busy={busyOp === "extract"}
              onClick={() => props.onRunExtract(parsedObjects)}
            >
              {busyOp === "extract" ? o.extract.running : `${o.extract.run} · ${extractCredits}`}
            </button>
          </section>

          <section className="bsl-object-card" aria-labelledby={`${id}-relight-lbl`}>
            <h3 id={`${id}-relight-lbl`} className="bsl-panel-subtitle">
              {o.relight.title}
            </h3>
            <p className="bsl-hint">{o.relight.hint}</p>
            <div className="bsl-seg" role="group" aria-label={o.maskedEdit.resLabel}>
              {(["1K", "2K"] as const).map((res) => (
                <button
                  key={res}
                  type="button"
                  className="bsl-seg-btn"
                  aria-checked={relightRes === res}
                  disabled={busy}
                  onClick={() => setRelightRes(res)}
                >
                  {res === "1K" ? o.maskedEdit.res1k : o.maskedEdit.res2k}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="bsl-btn bsl-object-cta bsl-num"
              data-variant="soft"
              data-layers-object-relight
              disabled={busy}
              aria-busy={busyOp === "relight"}
              onClick={() => props.onRunRelight(relightRes)}
            >
              {busyOp === "relight" ? o.relight.running : `${o.relight.run} · ${relightCredits}`}
            </button>
          </section>
        </div>
      ) : (
        <form
          className="bsl-object-stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !props.hasMask || editPrompt.trim().length < 3) return;
            props.onRunMaskedEdit({
              prompt: editPrompt.trim(),
              resolution: editRes,
              references,
            });
          }}
        >
          <p className="bsl-hint">{o.maskedEdit.hint}</p>

          <div className="bsl-object-mask-actions">
            <button
              type="button"
              className="bsl-btn"
              data-size="sm"
              data-variant={paintingMask ? "solid" : "soft"}
              aria-pressed={paintingMask}
              data-layers-object-paint
              onClick={() => props.onTool(paintingMask ? "move" : "objectMask")}
            >
              <LayerIcon name="mask" />
              <span>{paintingMask ? o.maskedEdit.paintingMask : o.maskedEdit.paintMask}</span>
            </button>
            <button
              type="button"
              className="bsl-btn"
              data-size="sm"
              data-variant="soft"
              disabled={!props.canMaskFromLayer || busy}
              data-layers-object-from-layer
              onClick={props.onMaskFromLayer}
            >
              <span>{o.maskedEdit.maskFromLayer}</span>
            </button>
            {props.hasMask && (
              <button
                type="button"
                className="bsl-btn"
                data-size="sm"
                data-variant="ghost"
                disabled={busy}
                onClick={props.onClearMask}
              >
                {o.maskedEdit.clearMask}
              </button>
            )}
          </div>

          <p className="bsl-advisory" data-tone={props.hasMask ? undefined : "warn"} role="status">
            {props.hasMask ? o.maskedEdit.maskReady : o.maskedEdit.maskEmpty}
          </p>

          <div className="bsl-field">
            <label className="bsl-label" htmlFor={`${id}-prompt`}>
              {o.maskedEdit.promptLabel}
            </label>
            <textarea
              id={`${id}-prompt`}
              className="bsl-input bsl-textarea"
              rows={3}
              value={editPrompt}
              placeholder={o.maskedEdit.promptPlaceholder}
              disabled={busy}
              data-layers-object-prompt
              onChange={(event) => {
                props.onClearError();
                setEditPrompt(event.target.value);
              }}
            />
          </div>

          <div className="bsl-field">
            <div className="bsl-object-ref-head">
              <span className="bsl-label">{o.maskedEdit.refsLabel}</span>
              <span className="bsl-count bsl-num">
                {references.length}/{MAX_OBJECT_REFS}
              </span>
            </div>
            <ul className="bsl-ref-grid">
              {references.map((ref, idx) => (
                <li key={ref.key} className="bsl-ref-card">
                  <span className="bsl-ref-thumb">
                    <img src={ref.thumbUrl ?? ref.url} alt="" draggable={false} />
                    <span className="bsl-num-badge bsl-num" aria-hidden="true">
                      {idx + 2}
                    </span>
                    <button
                      type="button"
                      className="bsl-ref-remove"
                      aria-label={o.maskedEdit.refsRemove}
                      onClick={() => setReferences((cur) => cur.filter((x) => x.key !== ref.key))}
                    >
                      <LayerIcon name="close" />
                    </button>
                  </span>
                </li>
              ))}
              {!fullRefs && (
                <li className="bsl-ref-card">
                  <button
                    type="button"
                    className="bsl-ref-add"
                    disabled={uploadingRefs || busy}
                    aria-label={o.maskedEdit.refsAdd}
                    title={o.maskedEdit.refsAdd}
                    onClick={() => fileRef.current?.click()}
                  >
                    <LayerIcon name="plus" />
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    className="bsl-sr"
                    tabIndex={-1}
                    accept={STUDIO_UPLOAD_MIMES.image.join(",")}
                    multiple
                    onChange={(event) => {
                      const picked = Array.from(event.target.files ?? []);
                      event.target.value = "";
                      if (picked.length) void ingestRefFiles(picked);
                    }}
                  />
                </li>
              )}
            </ul>
            {availableQuickRefs.length > 0 && !fullRefs && (
              <div className="bsl-object-quick-refs">
                {availableQuickRefs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="bsl-object-quick-btn"
                    disabled={busy}
                    onClick={() => addRefItem(item)}
                  >
                    <img src={item.thumbUrl ?? item.url} alt="" draggable={false} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bsl-field">
            <span className="bsl-label">{o.maskedEdit.resLabel}</span>
            <div className="bsl-seg" role="group" aria-label={o.maskedEdit.resLabel}>
              {(["1K", "2K"] as const).map((res) => (
                <button
                  key={res}
                  type="button"
                  className="bsl-seg-btn"
                  aria-checked={editRes === res}
                  disabled={busy}
                  onClick={() => setEditRes(res)}
                >
                  {res === "1K" ? o.maskedEdit.res1k : o.maskedEdit.res2k}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="bsl-btn bsl-object-cta bsl-num"
            data-variant="solid"
            disabled={busy || !props.hasMask || editPrompt.trim().length < 3}
            aria-busy={busyOp === "masked_edit"}
            data-layers-object-masked-send
          >
            {busyOp === "masked_edit" ? o.maskedEdit.running : `${o.maskedEdit.run} · ${maskedEditCredits}`}
          </button>
        </form>
      )}

      {props.errorNote && (
        <p className="bsl-error" role="alert">
          {props.errorNote}
        </p>
      )}
    </div>
  );
}
