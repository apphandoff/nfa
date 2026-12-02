'use client';

import { create } from 'zustand';
import { generateKeyBetween } from 'fractional-indexing';
import {
  clampZoom,
  getDirectChildren,
  getDescendantShapeIds,
  getPageShapesInOrder,
  getShapeLocalBounds,
  getShapeWorldBounds,
  getShapeWorldOrigin,
  getUnionBounds,
  NOTE_MIN_HEIGHT,
  NOTE_WIDTH,
  rectContainsRect,
  type CameraState,
  type Rect,
  type SnapGuide,
} from '@/lib/canvas/geometry';
import {
  compareFractionalIndex,
  createEmptyBoardSnapshot,
  diffRecordMaps,
  fromRecords,
  toRecords,
  writeShapeText,
  type RecordDiff,
} from '@/lib/canvas/records-adapter';
import {
  preparePastedRecords,
  serializeToTldrawClipboard,
  type ParsedTldrawClipboard,
} from '@/lib/canvas/tldraw-clipboard';
import {
  DEFAULT_TLDRAW_SCHEMA,
  type TLAlignStyle,
  type TLArrowheadStyle,
  type TLArrowKind,
  type TLArrowShape,
  type TLAssetRecord,
  type TLBindingRecord,
  type TLColorStyle,
  type TLDashStyle,
  type TLDrawShape,
  type TLFillStyle,
  type TLFontStyle,
  type TLFrameShape,
  type TLGeoShape,
  type TLGeoVariant,
  type TLGroupShape,
  type TLImageShape,
  type TLLineShape,
  type TLLineSpline,
  type TLNoteShape,
  type TLRecord,
  type TLSchemaSerialized,
  type TLShapeRecord,
  type TLSizeStyle,
  type TLStoreSnapshot,
  type TLTextShape,
  type TLVec,
} from '@/lib/canvas/tldraw-types';

export type CanvasTool =
  | 'select'
  | 'hand'
  | 'draw'
  | 'eraser'
  | 'arrow'
  | 'text'
  | 'note'
  | 'geo'
  | 'line'
  | 'frame'
  | 'image';

export interface ActiveStyleState {
  color: TLColorStyle;
  fill: TLFillStyle;
  dash: TLDashStyle;
  size: TLSizeStyle;
  font: TLFontStyle;
  align: TLAlignStyle;
  opacity: number;
  geo: TLGeoVariant;
  arrowheadStart: TLArrowheadStyle;
  arrowheadEnd: TLArrowheadStyle;
  arrowKind: TLArrowKind;
  spline: TLLineSpline;
}

const DEFAULT_STYLE: ActiveStyleState = {
  color: 'black',
  fill: 'none',
  dash: 'draw',
  size: 'm',
  font: 'sans',
  align: 'middle',
  opacity: 1,
  geo: 'rectangle',
  arrowheadStart: 'none',
  arrowheadEnd: 'arrow',
  arrowKind: 'arc',
  spline: 'line',
};

const MAX_HISTORY = 80;

function makeId(prefix: 'shape' | 'binding' | 'asset' | 'page'): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${raw}`;
}

function cloneRecords(records: Record<string, TLRecord>): Record<string, TLRecord> {
  if (typeof structuredClone === 'function') {
    return structuredClone(records);
  }
  return JSON.parse(JSON.stringify(records)) as Record<string, TLRecord>;
}

function getNextSiblingIndex(
  parentId: string,
  records: Record<string, TLRecord>
): string {
  const siblings = getDirectChildren(parentId, records);
  if (siblings.length === 0) return generateKeyBetween(null, null);
  const highest = siblings[siblings.length - 1].index;
  return generateKeyBetween(highest, null);
}

interface CanvasEditorStore {
  boardId: string | null;
  schema: TLSchemaSerialized;
  records: Record<string, TLRecord>;
  activePageId: string;
  camera: CameraState;
  tool: CanvasTool;
  selectedIds: string[];
  editingId: string | null;
  style: ActiveStyleState;
  gridVisible: boolean;
  snapEnabled: boolean;
  snapGuides: SnapGuide[];
  historyPast: Array<Record<string, TLRecord>>;
  historyFuture: Array<Record<string, TLRecord>>;
  clipboard: TLRecord[];
  /** Increments on every persisted document mutation */
  docVersion: number;
  /** Most recent diff since previous mutation (for incremental Supabase persistence) */
  lastDiff: RecordDiff | null;

  loadBoard: (boardId: string, snapshot: unknown, camera?: CameraState) => void;
  getSnapshot: () => TLStoreSnapshot;
  setCamera: (camera: CameraState) => void;
  panBy: (dxScreen: number, dyScreen: number) => void;
  zoomAt: (factor: number, screenCenter: TLVec) => void;
  zoomIn: (viewportCenter?: TLVec) => void;
  zoomOut: (viewportCenter?: TLVec) => void;
  zoomReset: (viewportCenter?: TLVec) => void;
  zoomToFit: (viewportW: number, viewportH: number) => void;

  setTool: (tool: CanvasTool, geoVariant?: TLGeoVariant) => void;
  setSelectedIds: (ids: string[]) => void;
  setEditingId: (id: string | null) => void;
  setGridVisible: (visible: boolean) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setSnapGuides: (guides: SnapGuide[]) => void;

  pushHistorySnapshot: () => void;
  mutateRecords: (
    mutator: (draft: Record<string, TLRecord>) => void,
    options?: { recordHistory?: boolean }
  ) => void;

  createGeoShape: (
    x: number,
    y: number,
    w: number,
    h: number,
    geo?: TLGeoVariant
  ) => TLGeoShape;
  createNoteShape: (x: number, y: number, text?: string) => TLNoteShape;
  createTextShape: (x: number, y: number, text?: string) => TLTextShape;
  createFrameShape: (x: number, y: number, w: number, h: number) => TLFrameShape;
  createArrowShape: (
    start: TLVec,
    end: TLVec,
    bindings?: {
      start?: { toId: string; normalizedAnchor: TLVec } | null;
      end?: { toId: string; normalizedAnchor: TLVec } | null;
    }
  ) => TLArrowShape;
  createLineShape: (start: TLVec, end: TLVec) => TLLineShape;
  createDrawShape: (origin: TLVec) => TLDrawShape;
  createImageShape: (
    asset: { src: string; name: string; w: number; h: number; mimeType: string },
    worldCenter: TLVec
  ) => TLImageShape;

  moveShapes: (ids: readonly string[], dx: number, dy: number, recordHistory?: boolean) => void;
  reparentShapesToFrames: (ids: readonly string[]) => void;
  resizeShape: (id: string, nextBounds: Rect) => void;
  rotateShape: (id: string, rotation: number) => void;
  updateShapeText: (id: string, text: string) => void;
  applyStyle: (patch: Partial<ActiveStyleState>) => void;

  deleteIds: (ids: readonly string[]) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  pasteTldrawClipboard: (
    parsed: ParsedTldrawClipboard,
    options?: { targetCenter?: TLVec; viewport?: { w: number; h: number } }
  ) => number;
  selectAll: () => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  toggleLockSelected: () => void;
  bringForward: () => void;
  sendBackward: () => void;
  bringToFront: () => void;
  sendToBack: () => void;
  undo: () => void;
  redo: () => void;
}

const initialEmpty = createEmptyBoardSnapshot();

export const useCanvasStore = create<CanvasEditorStore>((set, get) => ({
  boardId: null,
  schema: initialEmpty.schema,
  records: initialEmpty.store,
  activePageId: 'page:page',
  camera: { x: 0, y: 0, z: 1 },
  tool: 'select',
  selectedIds: [],
  editingId: null,
  style: { ...DEFAULT_STYLE },
  gridVisible: true,
  snapEnabled: true,
  snapGuides: [],
  historyPast: [],
  historyFuture: [],
  clipboard: [],
  docVersion: 0,
  lastDiff: null,

  loadBoard: (boardId, snapshot, camera) => {
    const model = fromRecords(snapshot);
    set({
      boardId,
      schema: model.schema,
      records: model.records,
      activePageId: model.activePageId,
      camera: camera ?? { x: 0, y: 0, z: 1 },
      selectedIds: [],
      editingId: null,
      snapGuides: [],
      historyPast: [],
      historyFuture: [],
      lastDiff: null,
    });
  },

  getSnapshot: () => {
    const { schema, records, activePageId } = get();
    return toRecords({ schema, records, activePageId });
  },

  setCamera: (camera) => set({ camera: { ...camera, z: clampZoom(camera.z) } }),

  panBy: (dxScreen, dyScreen) => {
    const { camera } = get();
    set({
      camera: {
        x: camera.x + dxScreen / camera.z,
        y: camera.y + dyScreen / camera.z,
        z: camera.z,
      },
    });
  },

  zoomAt: (factor, screenCenter) => {
    const { camera } = get();
    const nextZ = clampZoom(camera.z * factor);
    if (nextZ === camera.z) return;
    // Keep world point under screenCenter fixed
    const worldX = screenCenter.x / camera.z - camera.x;
    const worldY = screenCenter.y / camera.z - camera.y;
    set({
      camera: {
        x: screenCenter.x / nextZ - worldX,
        y: screenCenter.y / nextZ - worldY,
        z: nextZ,
      },
    });
  },

  zoomIn: (center) => {
    get().zoomAt(1.25, center ?? { x: 500, y: 360 });
  },

  zoomOut: (center) => {
    get().zoomAt(0.8, center ?? { x: 500, y: 360 });
  },

  zoomReset: (center) => {
    const { camera } = get();
    get().zoomAt(1 / camera.z, center ?? { x: 500, y: 360 });
  },

  zoomToFit: (viewportW, viewportH) => {
    const { records, activePageId } = get();
    const shapes = getPageShapesInOrder(records, activePageId).filter(
      (s) => s.type !== 'group'
    );
    if (shapes.length === 0) {
      set({ camera: { x: 0, y: 0, z: 1 } });
      return;
    }
    const union = getUnionBounds(shapes.map((s) => getShapeWorldBounds(s, records)));
    if (!union) return;
    const isDesktop = viewportW >= 1024;
    const sidebarEl =
      typeof document !== 'undefined'
        ? document.querySelector('[data-testid="canvas-sidebar"]')
        : null;
    const sidebarW = sidebarEl ? sidebarEl.getBoundingClientRect().width : 0;
    const padLeft = isDesktop ? Math.max(96, sidebarW + 32) : 64;
    const padRight = isDesktop ? 244 : 64;
    const padTop = 64;
    const padBottom = 112;
    const availW = Math.max(240, viewportW - padLeft - padRight);
    const availH = Math.max(200, viewportH - padTop - padBottom);
    const z = clampZoom(
      Math.min(1.25, availW / Math.max(1, union.w), availH / Math.max(1, union.h))
    );
    const cx = union.x + union.w / 2;
    const cy = union.y + union.h / 2;
    const safeCenterX = padLeft + availW / 2;
    const safeCenterY = padTop + availH / 2;
    set({
      camera: {
        x: safeCenterX / z - cx,
        y: safeCenterY / z - cy,
        z,
      },
    });
  },

  setTool: (tool, geoVariant) => {
    set((state) => ({
      tool,
      editingId: null,
      style: geoVariant ? { ...state.style, geo: geoVariant } : state.style,
    }));
  },

  setSelectedIds: (selectedIds) => {
    const { records, style } = get();
    // Sync style panel preview to first selected shape if any
    const nextStyle = { ...style };
    if (selectedIds.length > 0) {
      const first = records[selectedIds[0]];
      if (first && first.typeName === 'shape') {
        const s = first as TLShapeRecord;
        nextStyle.opacity = s.opacity;
        const p = s.props as Record<string, unknown>;
        if (typeof p.color === 'string') nextStyle.color = p.color as TLColorStyle;
        if (typeof p.fill === 'string') nextStyle.fill = p.fill as TLFillStyle;
        if (typeof p.dash === 'string') nextStyle.dash = p.dash as TLDashStyle;
        if (typeof p.size === 'string') nextStyle.size = p.size as TLSizeStyle;
        if (typeof p.font === 'string') nextStyle.font = p.font as TLFontStyle;
        if (typeof p.align === 'string') nextStyle.align = p.align as TLAlignStyle;
        if (typeof p.textAlign === 'string') nextStyle.align = p.textAlign as TLAlignStyle;
        if (typeof p.geo === 'string') nextStyle.geo = p.geo as TLGeoVariant;
        if (typeof p.arrowheadStart === 'string') {
          nextStyle.arrowheadStart = p.arrowheadStart as TLArrowheadStyle;
        }
        if (typeof p.arrowheadEnd === 'string') {
          nextStyle.arrowheadEnd = p.arrowheadEnd as TLArrowheadStyle;
        }
        if (p.kind === 'arc' || p.kind === 'elbow') nextStyle.arrowKind = p.kind;
        if (p.spline === 'line' || p.spline === 'cubic') nextStyle.spline = p.spline;
      }
    }
    set({ selectedIds, style: nextStyle });
  },

  setEditingId: (editingId) => set({ editingId }),
  setGridVisible: (gridVisible) => set({ gridVisible }),
  setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
  setSnapGuides: (snapGuides) => set({ snapGuides }),

  pushHistorySnapshot: () => {
    const { records, historyPast } = get();
    const past = [...historyPast, cloneRecords(records)].slice(-MAX_HISTORY);
    set({ historyPast: past, historyFuture: [] });
  },

  mutateRecords: (mutator, options) => {
    const prev = get().records;
    const draft = cloneRecords(prev);
    mutator(draft);
    const diff = diffRecordMaps(prev, draft);
    if (
      diff.added.length === 0 &&
      diff.updated.length === 0 &&
      diff.removed.length === 0
    ) {
      return;
    }

    set((state) => ({
      records: draft,
      docVersion: state.docVersion + 1,
      lastDiff: diff,
      historyPast: options?.recordHistory
        ? [...state.historyPast, prev].slice(-MAX_HISTORY)
        : state.historyPast,
      historyFuture: options?.recordHistory ? [] : state.historyFuture,
    }));
  },

  createGeoShape: (x, y, w, h, geoOverride) => {
    const { activePageId, records, style } = get();
    const shape: TLGeoShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'geo',
      parentId: activePageId,
      x,
      y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        w: Math.max(8, w),
        h: Math.max(8, h),
        geo: geoOverride ?? style.geo,
        dash: style.dash,
        url: '',
        scale: 1,
        color: style.color,
        labelColor: style.color,
        fill: style.fill,
        size: style.size,
        font: style.font,
        align: style.align,
        verticalAlign: 'middle',
        growY: 0,
        text: '',
      },
    };
    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createNoteShape: (x, y, text = '') => {
    const { activePageId, records, style } = get();
    const noteColor: TLColorStyle = style.color === 'black' ? 'yellow' : style.color;
    const shape: TLNoteShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'note',
      parentId: activePageId,
      x: x - NOTE_WIDTH / 2,
      y: y - NOTE_MIN_HEIGHT / 2,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        color: noteColor,
        size: style.size,
        font: style.font,
        align: style.align,
        verticalAlign: 'middle',
        labelColor: 'black',
        growY: 0,
        fontSizeAdjustment: 0,
        url: '',
        scale: 1,
        text,
      },
    };
    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createTextShape: (x, y, text = '') => {
    const { activePageId, records, style } = get();
    const shape: TLTextShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'text',
      parentId: activePageId,
      x,
      y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        color: style.color,
        size: style.size,
        w: 180,
        font: style.font,
        textAlign: style.align,
        autoSize: true,
        scale: 1,
        text,
      },
    };
    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createFrameShape: (x, y, w, h) => {
    const { activePageId, records, style } = get();
    const shape: TLFrameShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'frame',
      parentId: activePageId,
      x,
      y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        w: Math.max(80, w),
        h: Math.max(80, h),
        name: 'Frame',
        color: style.color,
      },
    };
    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createArrowShape: (startWorld, endWorld, bindings) => {
    const { activePageId, records, style } = get();
    const shape: TLArrowShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'arrow',
      parentId: activePageId,
      x: startWorld.x,
      y: startWorld.y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        kind: style.arrowKind,
        elbowMidPoint: 0.5,
        dash: style.dash,
        size: style.size,
        fill: style.fill,
        color: style.color,
        labelColor: style.color,
        bend: 0,
        start: { x: 0, y: 0 },
        end: { x: endWorld.x - startWorld.x, y: endWorld.y - startWorld.y },
        arrowheadStart: style.arrowheadStart,
        arrowheadEnd: style.arrowheadEnd,
        labelPosition: 0.5,
        font: style.font,
        scale: 1,
        text: '',
      },
    };

    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
        if (bindings?.start) {
          const b: TLBindingRecord = {
            id: makeId('binding'),
            typeName: 'binding',
            type: 'arrow',
            fromId: shape.id,
            toId: bindings.start.toId,
            props: {
              terminal: 'start',
              normalizedAnchor: bindings.start.normalizedAnchor,
              isExact: false,
              isPrecise: true,
              snap: 'none',
            },
            meta: {},
          };
          draft[b.id] = b;
        }
        if (bindings?.end) {
          const b: TLBindingRecord = {
            id: makeId('binding'),
            typeName: 'binding',
            type: 'arrow',
            fromId: shape.id,
            toId: bindings.end.toId,
            props: {
              terminal: 'end',
              normalizedAnchor: bindings.end.normalizedAnchor,
              isExact: false,
              isPrecise: true,
              snap: 'none',
            },
            meta: {},
          };
          draft[b.id] = b;
        }
      },
      { recordHistory: true }
    );
    return shape;
  },

  createLineShape: (startWorld, endWorld) => {
    const { activePageId, records, style } = get();
    const k1 = generateKeyBetween(null, null);
    const k2 = generateKeyBetween(k1, null);
    const shape: TLLineShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'line',
      parentId: activePageId,
      x: startWorld.x,
      y: startWorld.y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        dash: style.dash,
        size: style.size,
        color: style.color,
        spline: style.spline,
        points: {
          [k1]: { id: k1, index: k1, x: 0, y: 0 },
          [k2]: {
            id: k2,
            index: k2,
            x: endWorld.x - startWorld.x,
            y: endWorld.y - startWorld.y,
          },
        },
        scale: 1,
      },
    };

    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createDrawShape: (origin) => {
    const { activePageId, records, style } = get();
    const shape: TLDrawShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'draw',
      parentId: activePageId,
      x: origin.x,
      y: origin.y,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        color: style.color,
        fill: style.fill,
        dash: style.dash,
        size: style.size,
        segments: [{ type: 'free', points: [{ x: 0, y: 0, z: 0.5 }] }],
        isComplete: false,
        isClosed: false,
        isPen: false,
        scale: 1,
        scaleX: 1,
        scaleY: 1,
      },
    };
    get().mutateRecords(
      (draft) => {
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  createImageShape: (assetInfo, worldCenter) => {
    const { activePageId, records, style } = get();
    const maxDim = 420;
    const scale = Math.min(1, maxDim / Math.max(assetInfo.w || 320, assetInfo.h || 240));
    const w = Math.max(60, Math.round((assetInfo.w || 320) * scale));
    const h = Math.max(60, Math.round((assetInfo.h || 240) * scale));

    const asset: TLAssetRecord = {
      id: makeId('asset'),
      typeName: 'asset',
      type: 'image',
      props: {
        name: assetInfo.name,
        src: assetInfo.src,
        w: assetInfo.w || w,
        h: assetInfo.h || h,
        mimeType: assetInfo.mimeType || 'image/png',
        isAnimated: assetInfo.mimeType === 'image/gif',
      },
      meta: {},
    };

    const shape: TLImageShape = {
      id: makeId('shape'),
      typeName: 'shape',
      type: 'image',
      parentId: activePageId,
      x: worldCenter.x - w / 2,
      y: worldCenter.y - h / 2,
      rotation: 0,
      isLocked: false,
      opacity: style.opacity,
      index: getNextSiblingIndex(activePageId, records),
      meta: {},
      props: {
        w,
        h,
        assetId: asset.id,
        playing: true,
        url: '',
        crop: null,
        flipX: false,
        flipY: false,
        altText: assetInfo.name,
      },
    };

    get().mutateRecords(
      (draft) => {
        draft[asset.id] = asset;
        draft[shape.id] = shape;
      },
      { recordHistory: true }
    );
    return shape;
  },

  moveShapes: (ids, dx, dy, recordHistory = false) => {
    if (ids.length === 0 || (dx === 0 && dy === 0)) return;
    const idSet = new Set(ids);
    get().mutateRecords(
      (draft) => {
        for (const id of ids) {
          const rec = draft[id];
          if (!rec || rec.typeName !== 'shape') continue;
          const shape = rec as TLShapeRecord;
          if (shape.isLocked) continue;
          // Avoid double-moving if an ancestor is also being moved
          let ancestor = draft[shape.parentId];
          let hasMovingAncestor = false;
          while (ancestor && ancestor.typeName === 'shape') {
            if (idSet.has(ancestor.id)) {
              hasMovingAncestor = true;
              break;
            }
            ancestor = draft[(ancestor as TLShapeRecord).parentId];
          }
          if (hasMovingAncestor) continue;
          shape.x += dx;
          shape.y += dy;
        }
      },
      { recordHistory }
    );
  },

  reparentShapesToFrames: (ids) => {
    const { activePageId } = get();
    if (ids.length === 0) return;

    get().mutateRecords((draft) => {
      const frames = Object.values(draft).filter(
        (r): r is TLFrameShape =>
          r.typeName === 'shape' &&
          (r as TLShapeRecord).type === 'frame' &&
          (r as TLShapeRecord).parentId === activePageId
      );

      for (const id of ids) {
        const rec = draft[id];
        if (!rec || rec.typeName !== 'shape') continue;
        const shape = rec as TLShapeRecord;
        if (shape.type === 'frame' || shape.isLocked) continue;
        const parentRec = draft[shape.parentId];
        if (parentRec && parentRec.typeName === 'shape' && (parentRec as TLShapeRecord).type === 'group') {
          continue;
        }

        const worldBounds = getShapeWorldBounds(shape, draft);
        const worldOrigin = getShapeWorldOrigin(shape, draft);

        // Find topmost frame that fully contains the shape
        let targetFrame: TLFrameShape | null = null;
        for (const frame of frames) {
          if (frame.id === shape.id) continue;
          const frameBounds = getShapeWorldBounds(frame, draft);
          if (rectContainsRect(frameBounds, worldBounds)) {
            targetFrame = frame;
          }
        }

        const nextParentId = targetFrame ? targetFrame.id : activePageId;
        if (nextParentId !== shape.parentId) {
          if (targetFrame) {
            const frameOrigin = getShapeWorldOrigin(targetFrame, draft);
            shape.x = worldOrigin.x - frameOrigin.x;
            shape.y = worldOrigin.y - frameOrigin.y;
          } else {
            shape.x = worldOrigin.x;
            shape.y = worldOrigin.y;
          }
          shape.parentId = nextParentId;
          shape.index = getNextSiblingIndex(nextParentId, draft);
        }
      }
    });
  },

  resizeShape: (id, nextBounds) => {
    get().mutateRecords((draft) => {
      const rec = draft[id];
      if (!rec || rec.typeName !== 'shape') return;
      const shape = rec as TLShapeRecord;
      if (shape.isLocked) return;

      const parentOrigin =
        draft[shape.parentId]?.typeName === 'shape'
          ? getShapeWorldOrigin(draft[shape.parentId] as TLShapeRecord, draft)
          : { x: 0, y: 0 };

      const w = Math.max(12, nextBounds.w);
      const h = Math.max(12, nextBounds.h);
      shape.x = nextBounds.x - parentOrigin.x;
      shape.y = nextBounds.y - parentOrigin.y;

      if (shape.type === 'geo') {
        const g = shape as TLGeoShape;
        g.props.w = w;
        g.props.h = h;
        g.props.growY = 0;
        g.props.scale = 1;
      } else if (shape.type === 'frame' || shape.type === 'image') {
        const p = shape.props as { w: number; h: number };
        p.w = w;
        p.h = h;
      } else if (shape.type === 'text') {
        const t = shape as TLTextShape;
        t.props.w = Math.max(48, w);
        t.props.autoSize = false;
      } else if (shape.type === 'note') {
        const n = shape as TLNoteShape;
        n.props.scale = Math.max(0.4, Math.min(4, w / NOTE_WIDTH));
      } else if (shape.type === 'draw') {
        const d = shape as TLDrawShape;
        const oldLocal = getShapeLocalBounds(
          { ...d, props: { ...d.props, scaleX: 1, scaleY: 1 } },
          draft
        );
        d.props.scaleX = Math.max(0.1, w / Math.max(4, oldLocal.w));
        d.props.scaleY = Math.max(0.1, h / Math.max(4, oldLocal.h));
      }
    });
  },

  rotateShape: (id, rotation) => {
    get().mutateRecords((draft) => {
      const rec = draft[id];
      if (!rec || rec.typeName !== 'shape') return;
      const shape = rec as TLShapeRecord;
      if (shape.isLocked) return;
      shape.rotation = rotation;
    });
  },

  updateShapeText: (id, text) => {
    get().mutateRecords(
      (draft) => {
        const rec = draft[id];
        if (!rec || rec.typeName !== 'shape') return;
        const shape = rec as TLShapeRecord;
        if (shape.type === 'frame') {
          (shape as TLFrameShape).props.name = text;
          return;
        }
        shape.props = writeShapeText(
          shape.props as Record<string, unknown>,
          text
        ) as typeof shape.props;
        if (shape.type === 'note') {
          const lineCount = Math.max(1, text.split('\n').length + Math.floor(text.length / 22));
          (shape as TLNoteShape).props.growY = Math.max(0, (lineCount - 5) * 26);
        }
      },
      { recordHistory: true }
    );
  },

  applyStyle: (patch) => {
    const { selectedIds } = get();
    set((state) => ({ style: { ...state.style, ...patch } }));

    if (selectedIds.length === 0) return;

    get().mutateRecords(
      (draft) => {
        const targets = getDescendantShapeIds(selectedIds, draft);
        for (const id of targets) {
          const rec = draft[id];
          if (!rec || rec.typeName !== 'shape') continue;
          const shape = rec as TLShapeRecord;
          if (shape.isLocked) continue;

          if (patch.opacity !== undefined) {
            shape.opacity = Math.max(0.1, Math.min(1, patch.opacity));
          }
          const p = shape.props as Record<string, unknown>;
          if (patch.color !== undefined && 'color' in p) {
            p.color = patch.color;
            if ('labelColor' in p && shape.type !== 'note') {
              p.labelColor = patch.color;
            }
          }
          if (patch.fill !== undefined && 'fill' in p) p.fill = patch.fill;
          if (patch.dash !== undefined && 'dash' in p) p.dash = patch.dash;
          if (patch.size !== undefined && 'size' in p) p.size = patch.size;
          if (patch.font !== undefined && 'font' in p) p.font = patch.font;
          if (patch.align !== undefined) {
            if ('align' in p) p.align = patch.align;
            if ('textAlign' in p) p.textAlign = patch.align;
          }
          if (patch.geo !== undefined && shape.type === 'geo') p.geo = patch.geo;
          if (patch.arrowheadStart !== undefined && shape.type === 'arrow') {
            p.arrowheadStart = patch.arrowheadStart;
          }
          if (patch.arrowheadEnd !== undefined && shape.type === 'arrow') {
            p.arrowheadEnd = patch.arrowheadEnd;
          }
          if (patch.arrowKind !== undefined && shape.type === 'arrow') {
            p.kind = patch.arrowKind;
          }
          if (patch.spline !== undefined && shape.type === 'line') {
            p.spline = patch.spline;
          }
        }
      },
      { recordHistory: true }
    );
  },

  deleteIds: (ids) => {
    if (ids.length === 0) return;
    get().mutateRecords(
      (draft) => {
        const toDelete = new Set(getDescendantShapeIds(ids, draft));
        // Skip locked root shapes
        for (const id of ids) {
          const rec = draft[id];
          if (rec && rec.typeName === 'shape' && (rec as TLShapeRecord).isLocked) {
            toDelete.delete(id);
          }
        }
        for (const id of toDelete) {
          delete draft[id];
        }
        // Remove any bindings connected to deleted shapes
        for (const [key, rec] of Object.entries(draft)) {
          if (rec.typeName === 'binding') {
            const b = rec as TLBindingRecord;
            if (toDelete.has(b.fromId) || toDelete.has(b.toId)) {
              delete draft[key];
            }
          }
        }
      },
      { recordHistory: true }
    );
    set((state) => ({
      selectedIds: state.selectedIds.filter((id) => !ids.includes(id)),
      editingId: state.editingId && ids.includes(state.editingId) ? null : state.editingId,
    }));
  },

  deleteSelected: () => {
    get().deleteIds(get().selectedIds);
  },

  duplicateSelected: () => {
    const { selectedIds, records } = get();
    if (selectedIds.length === 0) return;

    const allIds = getDescendantShapeIds(selectedIds, records);
    const idMap = new Map<string, string>();
    for (const oldId of allIds) {
      idMap.set(oldId, makeId('shape'));
    }

    const newRootIds: string[] = [];

    get().mutateRecords(
      (draft) => {
        for (const oldId of allIds) {
          const orig = records[oldId];
          if (!orig || orig.typeName !== 'shape') continue;
          const copy = JSON.parse(JSON.stringify(orig)) as TLShapeRecord;
          const newId = idMap.get(oldId)!;
          copy.id = newId;
          copy.isLocked = false;
          if (idMap.has(copy.parentId)) {
            copy.parentId = idMap.get(copy.parentId)!;
          } else {
            copy.x += 24;
            copy.y += 24;
            copy.index = getNextSiblingIndex(copy.parentId, draft);
            newRootIds.push(newId);
          }
          draft[newId] = copy;
        }

        // Duplicate bindings whose both endpoints were duplicated
        for (const rec of Object.values(records)) {
          if (rec.typeName === 'binding') {
            const b = rec as TLBindingRecord;
            const newFrom = idMap.get(b.fromId);
            const newTo = idMap.get(b.toId);
            if (newFrom && newTo) {
              const bCopy = JSON.parse(JSON.stringify(b)) as TLBindingRecord;
              bCopy.id = makeId('binding');
              bCopy.fromId = newFrom;
              bCopy.toId = newTo;
              draft[bCopy.id] = bCopy;
            }
          }
        }
      },
      { recordHistory: true }
    );

    if (newRootIds.length > 0) {
      set({ selectedIds: newRootIds });
    }
  },

  copySelected: () => {
    const { selectedIds, records, schema } = get();
    if (selectedIds.length === 0) return;
    const allIds = new Set(getDescendantShapeIds(selectedIds, records));
    const copied: TLRecord[] = [];
    const shapes: TLShapeRecord[] = [];
    const bindings: TLBindingRecord[] = [];
    const assetIds = new Set<string>();

    for (const id of allIds) {
      const rec = records[id];
      if (!rec) continue;
      const cloned = JSON.parse(JSON.stringify(rec)) as TLRecord;
      copied.push(cloned);
      if (cloned.typeName === 'shape') {
        shapes.push(cloned as TLShapeRecord);
        const maybeAssetId = (cloned.props as Record<string, unknown>)?.assetId;
        if (typeof maybeAssetId === 'string') assetIds.add(maybeAssetId);
      }
    }
    for (const rec of Object.values(records)) {
      if (rec.typeName === 'binding') {
        const b = rec as TLBindingRecord;
        if (allIds.has(b.fromId) && allIds.has(b.toId)) {
          const cloned = JSON.parse(JSON.stringify(b)) as TLBindingRecord;
          copied.push(cloned);
          bindings.push(cloned);
        }
      }
    }

    const assets: TLAssetRecord[] = [];
    for (const aid of assetIds) {
      const a = records[aid];
      if (a && a.typeName === 'asset') {
        assets.push(JSON.parse(JSON.stringify(a)) as TLAssetRecord);
      }
    }

    set({ clipboard: copied });

    // Also mirror to system clipboard in real tldraw v3 format so cross-tab & tldraw.com paste works
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        const { json, html } = serializeToTldrawClipboard(shapes, bindings, assets, schema);
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
          void navigator.clipboard
            .write([
              new ClipboardItem({
                'text/plain': new Blob([json], { type: 'text/plain' }),
                'text/html': new Blob([html], { type: 'text/html' }),
              }),
            ])
            .catch(() => {
              void navigator.clipboard.writeText?.(json).catch(() => {});
            });
        } else {
          void navigator.clipboard.writeText?.(json).catch(() => {});
        }
      } catch {
        // ignore clipboard permission issues
      }
    }
  },

  pasteClipboard: () => {
    const { clipboard, activePageId } = get();
    if (clipboard.length === 0) return;

    const idMap = new Map<string, string>();
    for (const rec of clipboard) {
      if (rec.typeName === 'shape') idMap.set(rec.id, makeId('shape'));
    }

    const newRootIds: string[] = [];
    get().mutateRecords(
      (draft) => {
        for (const rec of clipboard) {
          if (rec.typeName !== 'shape') continue;
          const copy = JSON.parse(JSON.stringify(rec)) as TLShapeRecord;
          const newId = idMap.get(rec.id)!;
          copy.id = newId;
          copy.isLocked = false;
          if (idMap.has(copy.parentId)) {
            copy.parentId = idMap.get(copy.parentId)!;
          } else {
            copy.parentId = activePageId;
            copy.x += 28;
            copy.y += 28;
            copy.index = getNextSiblingIndex(activePageId, draft);
            newRootIds.push(newId);
          }
          draft[newId] = copy;
        }

        for (const rec of clipboard) {
          if (rec.typeName !== 'binding') continue;
          const b = JSON.parse(JSON.stringify(rec)) as TLBindingRecord;
          const newFrom = idMap.get(b.fromId);
          const newTo = idMap.get(b.toId);
          if (newFrom && newTo) {
            b.id = makeId('binding');
            b.fromId = newFrom;
            b.toId = newTo;
            draft[b.id] = b;
          }
        }
      },
      { recordHistory: true }
    );

    if (newRootIds.length > 0) {
      set({ selectedIds: newRootIds });
    }
  },

  pasteTldrawClipboard: (parsed, options) => {
    const { records, activePageId } = get();
    const existingShapesOnPage = getPageShapesInOrder(records, activePageId);
    const canvasWasEmpty = existingShapesOnPage.length === 0;

    const prepared = preparePastedRecords(parsed, records, activePageId, {
      targetCenter: canvasWasEmpty ? null : options?.targetCenter ?? null,
      preserveOrigin: canvasWasEmpty,
    });

    if (prepared.recordsToInsert.length === 0) return 0;

    get().mutateRecords(
      (draft) => {
        for (const rec of prepared.recordsToInsert) {
          draft[rec.id] = rec;
        }
      },
      { recordHistory: true }
    );

    if (prepared.newRootIds.length > 0) {
      set({ selectedIds: prepared.newRootIds, tool: 'select', editingId: null });
    }

    // Auto zoom-to-fit when pasting onto an empty canvas or pasting a multi-shape workflow
    if (options?.viewport && (canvasWasEmpty || prepared.pastedShapeCount >= 4)) {
      get().zoomToFit(options.viewport.w, options.viewport.h);
    }

    return prepared.pastedShapeCount;
  },

  selectAll: () => {
    const { records, activePageId } = get();
    const topLevel = getDirectChildren(activePageId, records).map((s) => s.id);
    set({ selectedIds: topLevel });
  },

  groupSelected: () => {
    const { selectedIds, records, activePageId } = get();
    if (selectedIds.length < 2) return;

    const shapes = selectedIds
      .map((id) => records[id])
      .filter((r): r is TLShapeRecord => Boolean(r && r.typeName === 'shape'));
    if (shapes.length < 2) return;

    const union = getUnionBounds(shapes.map((s) => getShapeWorldBounds(s, records)));
    if (!union) return;

    const groupId = makeId('shape');
    get().mutateRecords(
      (draft) => {
        const group: TLGroupShape = {
          id: groupId,
          typeName: 'shape',
          type: 'group',
          parentId: activePageId,
          x: union.x,
          y: union.y,
          rotation: 0,
          isLocked: false,
          opacity: 1,
          index: getNextSiblingIndex(activePageId, draft),
          meta: {},
          props: {},
        };
        draft[groupId] = group;

        let prevKey: string | null = null;
        for (const s of shapes) {
          const target = draft[s.id] as TLShapeRecord | undefined;
          if (!target) continue;
          const worldOrigin = getShapeWorldOrigin(target, draft);
          target.parentId = groupId;
          target.x = worldOrigin.x - union.x;
          target.y = worldOrigin.y - union.y;
          prevKey = generateKeyBetween(prevKey, null);
          target.index = prevKey;
        }
      },
      { recordHistory: true }
    );

    set({ selectedIds: [groupId] });
  },

  ungroupSelected: () => {
    const { selectedIds, records, activePageId } = get();
    const groupIds = selectedIds.filter((id) => {
      const r = records[id];
      return r && r.typeName === 'shape' && (r as TLShapeRecord).type === 'group';
    });
    if (groupIds.length === 0) return;

    const freedIds: string[] = [];
    get().mutateRecords(
      (draft) => {
        for (const gid of groupIds) {
          const group = draft[gid] as TLGroupShape | undefined;
          if (!group) continue;
          const targetParent = group.parentId || activePageId;
          const children = getDirectChildren(gid, draft);
          for (const child of children) {
            const worldOrigin = getShapeWorldOrigin(child, draft);
            const parentOrigin =
              draft[targetParent]?.typeName === 'shape'
                ? getShapeWorldOrigin(draft[targetParent] as TLShapeRecord, draft)
                : { x: 0, y: 0 };
            child.parentId = targetParent;
            child.x = worldOrigin.x - parentOrigin.x;
            child.y = worldOrigin.y - parentOrigin.y;
            child.rotation = (child.rotation || 0) + (group.rotation || 0);
            child.index = getNextSiblingIndex(targetParent, draft);
            freedIds.push(child.id);
          }
          delete draft[gid];
        }
      },
      { recordHistory: true }
    );

    set({ selectedIds: freedIds });
  },

  toggleLockSelected: () => {
    const { selectedIds, records } = get();
    if (selectedIds.length === 0) return;
    const anyUnlocked = selectedIds.some((id) => {
      const r = records[id];
      return r && r.typeName === 'shape' && !(r as TLShapeRecord).isLocked;
    });
    get().mutateRecords(
      (draft) => {
        for (const id of selectedIds) {
          const r = draft[id];
          if (r && r.typeName === 'shape') {
            (r as TLShapeRecord).isLocked = anyUnlocked;
          }
        }
      },
      { recordHistory: true }
    );
  },

  bringForward: () => {
    const { selectedIds } = get();
    if (selectedIds.length === 0) return;
    get().mutateRecords(
      (draft) => {
        for (const id of selectedIds) {
          const s = draft[id] as TLShapeRecord | undefined;
          if (!s || s.typeName !== 'shape') continue;
          const siblings = getDirectChildren(s.parentId, draft);
          const idx = siblings.findIndex((c) => c.id === id);
          if (idx < 0 || idx === siblings.length - 1) continue;
          const next = siblings[idx + 1];
          const afterNext = siblings[idx + 2] ?? null;
          s.index = generateKeyBetween(next.index, afterNext ? afterNext.index : null);
        }
      },
      { recordHistory: true }
    );
  },

  sendBackward: () => {
    const { selectedIds } = get();
    if (selectedIds.length === 0) return;
    get().mutateRecords(
      (draft) => {
        for (const id of selectedIds) {
          const s = draft[id] as TLShapeRecord | undefined;
          if (!s || s.typeName !== 'shape') continue;
          const siblings = getDirectChildren(s.parentId, draft);
          const idx = siblings.findIndex((c) => c.id === id);
          if (idx <= 0) continue;
          const prev = siblings[idx - 1];
          const beforePrev = siblings[idx - 2] ?? null;
          s.index = generateKeyBetween(beforePrev ? beforePrev.index : null, prev.index);
        }
      },
      { recordHistory: true }
    );
  },

  bringToFront: () => {
    const { selectedIds } = get();
    if (selectedIds.length === 0) return;
    get().mutateRecords(
      (draft) => {
        for (const id of selectedIds) {
          const s = draft[id] as TLShapeRecord | undefined;
          if (!s || s.typeName !== 'shape') continue;
          s.index = getNextSiblingIndex(s.parentId, draft);
        }
      },
      { recordHistory: true }
    );
  },

  sendToBack: () => {
    const { selectedIds } = get();
    if (selectedIds.length === 0) return;
    get().mutateRecords(
      (draft) => {
        for (const id of selectedIds) {
          const s = draft[id] as TLShapeRecord | undefined;
          if (!s || s.typeName !== 'shape') continue;
          const siblings = getDirectChildren(s.parentId, draft).sort((a, b) =>
            compareFractionalIndex(a.index, b.index)
          );
          if (siblings.length === 0 || siblings[0].id === id) continue;
          s.index = generateKeyBetween(null, siblings[0].index);
        }
      },
      { recordHistory: true }
    );
  },

  undo: () => {
    const { historyPast, records, historyFuture } = get();
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    const diff = diffRecordMaps(records, previous);
    set((state) => ({
      records: previous,
      historyPast: historyPast.slice(0, -1),
      historyFuture: [records, ...historyFuture].slice(0, MAX_HISTORY),
      selectedIds: state.selectedIds.filter((id) => id in previous),
      editingId: null,
      docVersion: state.docVersion + 1,
      lastDiff: diff,
    }));
  },

  redo: () => {
    const { historyFuture, records, historyPast } = get();
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    const diff = diffRecordMaps(records, next);
    set((state) => ({
      records: next,
      historyPast: [...historyPast, records].slice(-MAX_HISTORY),
      historyFuture: historyFuture.slice(1),
      selectedIds: state.selectedIds.filter((id) => id in next),
      editingId: null,
      docVersion: state.docVersion + 1,
      lastDiff: diff,
    }));
  },
}));

export { DEFAULT_TLDRAW_SCHEMA };
