'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { generateKeyBetween } from 'fractional-indexing';
import {
  buildDrawPath,
  buildLinePath,
  findBindableTarget,
  getArrowBindings,
  getPageShapesInOrder,
  getGeoPath,
  getShapeLocalBounds,
  getShapeWorldBounds,
  getShapeWorldOrigin,
  getShapeWorldTransform,
  getShapesInMarquee,
  getSortedLinePoints,
  getUnionBounds,
  hitTestPoint,
  resolveArrowGeometry,
  screenToWorld,
  snapDeltaToShapesOrGrid,
  type Rect,
} from '@/lib/canvas/geometry';
import {
  getAssets,
  readShapeText,
} from '@/lib/canvas/records-adapter';
import { useCanvasStore } from '@/lib/canvas/store';
import { extractTldrawFromDataTransfer } from '@/lib/canvas/tldraw-clipboard';
import {
  FONT_FAMILY_BY_TOKEN,
  FONT_SIZE_BY_SIZE,
  getColorSwatch,
  STROKE_WIDTH_BY_SIZE,
  type TLArrowheadStyle,
  type TLArrowShape,
  type TLBindingRecord,
  type TLDashStyle,
  type TLDrawShape,
  type TLFrameShape,
  type TLGeoShape,
  type TLImageShape,
  type TLLineShape,
  type TLNoteShape,
  type TLRichTextDoc,
  type TLShapeRecord,
  type TLTextShape,
  type TLVec,
} from '@/lib/canvas/tldraw-types';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface DragSession {
  kind:
    | 'pan'
    | 'move'
    | 'marquee'
    | 'create-geo'
    | 'create-frame'
    | 'create-arrow'
    | 'create-line'
    | 'draw'
    | 'erase'
    | 'resize'
    | 'rotate'
    | 'arrow-handle'
    | 'arrow-bend'
    | 'line-point';
  startScreen: TLVec;
  startWorld: TLVec;
  lastScreen: TLVec;
  lastWorld: TLVec;
  shapeId?: string;
  handle?: ResizeHandle;
  arrowTerminal?: 'start' | 'end';
  linePointId?: string;
  initialBounds?: Rect;
  initialRotation?: number;
  initialCenter?: TLVec;
  startBinding?: { toId: string; normalizedAnchor: TLVec } | null;
  erasedIds?: Set<string>;
  moved?: boolean;
  historyPushed?: boolean;
}

function getStrokeDashArray(dash: TLDashStyle, strokeWidth: number): string | undefined {
  switch (dash) {
    case 'dashed':
      return `${Math.max(6, strokeWidth * 2.4).toFixed(1)} ${Math.max(5, strokeWidth * 2.1).toFixed(1)}`;
    case 'dotted':
      return `0.1 ${Math.max(4.5, strokeWidth * 2.5).toFixed(1)}`;
    default:
      return undefined;
  }
}

interface RichTextMark {
  type?: string;
  attrs?: Record<string, unknown>;
}

interface RichTextChildNode {
  type?: string;
  text?: string;
  marks?: RichTextMark[];
}

function renderRichTextContent(
  props: Record<string, unknown>,
  theme: 'space' | 'paper'
): React.ReactNode {
  const rt = props.richText as TLRichTextDoc | undefined;
  const linkColor = theme === 'space' ? '#60a5fa' : '#2563eb';

  if (rt && typeof rt === 'object' && Array.isArray(rt.content) && rt.content.length > 0) {
    return rt.content.map((block, blockIdx) => {
      const children = Array.isArray(block?.content)
        ? (block.content as RichTextChildNode[])
        : [];
      if (children.length === 0) {
        return (
          <p key={blockIdx} style={{ margin: 0, minHeight: '1.35em' }}>
            {'\u00A0'}
          </p>
        );
      }

      return (
        <p key={blockIdx} style={{ margin: 0, minHeight: '1.35em' }}>
          {children.map((node, nodeIdx) => {
            if (node?.type === 'hardBreak') {
              return <br key={nodeIdx} />;
            }
            const text = typeof node?.text === 'string' ? node.text : '';
            const marks = Array.isArray(node?.marks) ? node.marks : [];
            if (marks.length === 0) {
              return <span key={nodeIdx}>{text}</span>;
            }

            const style: React.CSSProperties = {};
            const decorations: string[] = [];

            for (const mark of marks) {
              if (!mark?.type) continue;
              if (mark.type === 'link') {
                style.color = linkColor;
                decorations.push('underline');
                style.textUnderlineOffset = '2px';
                style.textDecorationThickness = '1.5px';
              } else if (mark.type === 'code') {
                style.fontFamily = FONT_FAMILY_BY_TOKEN.mono;
                style.fontSize = '0.92em';
              } else if (mark.type === 'bold' || mark.type === 'strong') {
                style.fontWeight = 700;
              } else if (mark.type === 'italic' || mark.type === 'em') {
                style.fontStyle = 'italic';
              } else if (mark.type === 'strike') {
                decorations.push('line-through');
              } else if (mark.type === 'highlight') {
                style.backgroundColor =
                  theme === 'space' ? 'rgba(250, 204, 21, 0.25)' : 'rgba(254, 240, 138, 0.75)';
                style.borderRadius = '2px';
              }
            }

            if (decorations.length > 0) {
              style.textDecoration = decorations.join(' ');
            }

            return (
              <span key={nodeIdx} style={style}>
                {text}
              </span>
            );
          })}
        </p>
      );
    });
  }

  const plain = readShapeText(props);
  return plain || ' ';
}

function isSafeImageSrc(src: string | null | undefined): src is string {
  if (!src || typeof src !== 'string') return false;
  if (src.startsWith('/')) return true;
  if (src.startsWith('data:image/')) return true;
  if (src.startsWith('blob:')) return true;
  try {
    const u = new URL(src);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderArrowhead(
  style: TLArrowheadStyle,
  tip: TLVec,
  angle: number,
  color: string,
  strokeWidth: number,
  key: string
) {
  if (style === 'none') return null;
  const size = Math.max(10, strokeWidth * 3.4);
  const deg = (angle * 180) / Math.PI;
  const transform = `translate(${tip.x.toFixed(2)}, ${tip.y.toFixed(2)}) rotate(${deg.toFixed(2)})`;

  switch (style) {
    case 'arrow':
      return (
        <path
          key={key}
          transform={transform}
          d={`M ${-size} ${-size * 0.55} L 0 0 L ${-size} ${size * 0.55}`}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'triangle':
      return (
        <path
          key={key}
          transform={transform}
          d={`M ${-size} ${-size * 0.5} L 0 0 L ${-size} ${size * 0.5} Z`}
          fill={color}
          stroke={color}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      );
    case 'inverted':
      return (
        <path
          key={key}
          transform={transform}
          d={`M 0 ${-size * 0.5} L ${-size} 0 L 0 ${size * 0.5} Z`}
          fill={color}
          stroke={color}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      );
    case 'square':
      return (
        <rect
          key={key}
          transform={transform}
          x={-size * 0.75}
          y={-size * 0.38}
          width={size * 0.75}
          height={size * 0.75}
          fill={color}
        />
      );
    case 'dot':
      return (
        <circle
          key={key}
          transform={transform}
          cx={-size * 0.25}
          cy={0}
          r={size * 0.36}
          fill={color}
        />
      );
    case 'diamond':
      return (
        <path
          key={key}
          transform={transform}
          d={`M 0 0 L ${-size * 0.5} ${-size * 0.42} L ${-size} 0 L ${-size * 0.5} ${size * 0.42} Z`}
          fill={color}
        />
      );
    case 'pipe':
    case 'bar':
      return (
        <line
          key={key}
          transform={transform}
          x1={0}
          y1={-size * 0.55}
          x2={0}
          y2={size * 0.55}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      );
    default:
      return null;
  }
}

interface CanvasRendererProps {
  onUploadImageFile: (file: File, worldPos?: TLVec) => Promise<void>;
  onViewportResize: (size: { w: number; h: number }) => void;
}

export function CanvasRenderer({
  onUploadImageFile,
  onViewportResize,
}: CanvasRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const spaceHeldRef = useRef(false);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);

  const [spaceCursor, setSpaceCursor] = useState(false);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [snapTargetId, setSnapTargetId] = useState<string | null>(null);
  const [eraserTrail, setEraserTrail] = useState<TLVec[]>([]);

  const theme = useSettingsStore((s) => s.resolvedTheme);
  const view = useUiStore((s) => s.view);
  const captureOpen = useUiStore((s) => s.captureOpen);

  const records = useCanvasStore((s) => s.records);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const camera = useCanvasStore((s) => s.camera);
  const tool = useCanvasStore((s) => s.tool);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const editingId = useCanvasStore((s) => s.editingId);
  const gridVisible = useCanvasStore((s) => s.gridVisible);
  const snapGuides = useCanvasStore((s) => s.snapGuides);

  const orderedShapes = useMemo(
    () => getPageShapesInOrder(records, activePageId),
    [records, activePageId]
  );
  const assets = useMemo(() => getAssets(records), [records]);

  // Track container dimensions for Zoom-to-fit and center zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const notify = () => {
      const rect = el.getBoundingClientRect();
      onViewportResize({ w: rect.width || 1280, h: rect.height || 800 });
    };
    notify();
    const ro = new ResizeObserver(notify);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportResize]);

  // Focus inline text editor when editingId changes
  useEffect(() => {
    if (!editingId) return;
    const frame = window.requestAnimationFrame(() => {
      const ta = editTextareaRef.current;
      if (ta) {
        ta.focus();
        ta.select();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingId]);

  const getLocalScreenPoint = useCallback((clientX: number, clientY: number): TLVec => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  // Wheel pan + Ctrl/Cmd/pinch zoom (native non-passive listener)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (useUiStore.getState().view !== 'agenda') return;
      e.preventDefault();
      const store = useCanvasStore.getState();
      const rect = el.getBoundingClientRect();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };

      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.0045);
        store.zoomAt(factor, pt);
      } else {
        store.panBy(-e.deltaX, -e.deltaY);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Agenda keyboard shortcuts (active only when agenda is open and no input/textarea is focused)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (view !== 'agenda' || captureOpen) return;

      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const store = useCanvasStore.getState();

      if (e.key === 'Escape') {
        if (store.editingId) {
          store.setEditingId(null);
          return;
        }
        if (store.selectedIds.length > 0) {
          store.setSelectedIds([]);
          return;
        }
        if (store.tool !== 'select') {
          store.setTool('select');
        }
        return;
      }

      if (inEditable) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        spaceHeldRef.current = true;
        setSpaceCursor(true);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        store.duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) store.ungroupSelected();
        else store.groupSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        if (store.selectedIds.length > 0) {
          e.preventDefault();
          store.copySelected();
        }
        return;
      }
      // Do NOT preventDefault on mod+v here — let native `paste` fire so external tldraw.com
      // clipboard payloads, images, and internal copies all work seamlessly.
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        store.selectAll();
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        store.zoomIn(
          rect ? { x: rect.width / 2, y: rect.height / 2 } : undefined
        );
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        store.zoomOut(
          rect ? { x: rect.width / 2, y: rect.height / 2 } : undefined
        );
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        store.zoomReset(
          rect ? { x: rect.width / 2, y: rect.height / 2 } : undefined
        );
        return;
      }

      if (e.shiftKey && e.key === '!') {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        store.zoomToFit(rect?.width ?? 1280, rect?.height ?? 800);
        return;
      }

      if (e.key === 'Enter' && !mod && !e.altKey && store.selectedIds.length === 1) {
        const rec = store.records[store.selectedIds[0]];
        if (
          rec &&
          rec.typeName === 'shape' &&
          !rec.isLocked &&
          (rec.type === 'geo' ||
            rec.type === 'text' ||
            rec.type === 'note' ||
            rec.type === 'arrow' ||
            rec.type === 'frame')
        ) {
          e.preventDefault();
          store.setEditingId(rec.id);
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedIds.length > 0) {
          e.preventDefault();
          store.deleteSelected();
        }
        return;
      }

      if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        store.selectedIds.length > 0
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store.moveShapes(store.selectedIds, dx, dy, true);
        return;
      }

      if (!mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'v') store.setTool('select');
        else if (lower === 'h') store.setTool('hand');
        else if (lower === 'd') store.setTool('draw');
        else if (lower === 'e') store.setTool('eraser');
        else if (lower === 'a') store.setTool('arrow');
        else if (lower === 't') store.setTool('text');
        else if (lower === 'n') store.setTool('note');
        else if (lower === 'r') store.setTool('geo', 'rectangle');
        else if (lower === 'o') store.setTool('geo', 'ellipse');
        else if (lower === 'l') store.setTool('line');
        else if (lower === 'f') store.setTool('frame');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
        setSpaceCursor(false);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (view !== 'agenda' || captureOpen) return;

      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inEditable) return;

      const dt = e.clipboardData;
      const store = useCanvasStore.getState();

      // 1. Real tldraw clipboard payload (from tldraw.com, copied JSON/markdown, or another nfa board)
      const tldrawContent = extractTldrawFromDataTransfer(dt);
      if (tldrawContent) {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        const vw = rect?.width || 1280;
        const vh = rect?.height || 800;
        const centerWorld = screenToWorld({ x: vw / 2, y: vh / 2 }, store.camera);
        const count = store.pasteTldrawClipboard(tldrawContent, {
          targetCenter: centerWorld,
          viewport: { w: vw, h: vh },
        });
        if (count > 0) {
          useUiStore.getState().showToast({
            message: count === 1 ? 'pasted 1 shape' : `pasted ${count} shapes`,
            durationMs: 2200,
          });
        }
        return;
      }

      // 2. Pasted image file
      const items = dt?.items;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              void onUploadImageFile(file);
              return;
            }
          }
        }
      }

      // 3. Fallback to internal canvas clipboard if present
      if (store.clipboard.length > 0) {
        e.preventDefault();
        store.pasteClipboard();
        return;
      }

      // 4. Plain text paste -> create a text shape centered in viewport
      const plain = dt?.getData('text/plain')?.trim();
      if (plain) {
        e.preventDefault();
        const rect = containerRef.current?.getBoundingClientRect();
        const vw = rect?.width || 1280;
        const vh = rect?.height || 800;
        const centerWorld = screenToWorld({ x: vw / 2, y: vh / 2 }, store.camera);
        const created = store.createTextShape(centerWorld.x - 90, centerWorld.y - 16, plain);
        store.setSelectedIds([created.id]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
    };
  }, [view, captureOpen, onUploadImageFile]);

  // Pointer handlers on canvas surface
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return; // ignore right-click
    const store = useCanvasStore.getState();

    // Blur any previously focused toolbar/style button so canvas shortcuts work immediately
    if (document.activeElement instanceof HTMLButtonElement) {
      document.activeElement.blur();
    }

    // Commit any active inline text edit when clicking outside it
    if (store.editingId) {
      store.setEditingId(null);
    }

    const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
    const worldPt = screenToWorld(screenPt, store.camera);

    // Middle mouse button, Space-drag, or Hand tool -> Pan
    if (e.button === 1 || spaceHeldRef.current || store.tool === 'hand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'pan',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
      };
      return;
    }

    // Text tool: click to place and edit immediately
    if (store.tool === 'text') {
      e.preventDefault();
      const created = store.createTextShape(worldPt.x, worldPt.y, '');
      store.setTool('select');
      store.setSelectedIds([created.id]);
      store.setEditingId(created.id);
      return;
    }

    // Note tool: click to place sticky note and edit immediately
    if (store.tool === 'note') {
      e.preventDefault();
      const created = store.createNoteShape(worldPt.x, worldPt.y, '');
      store.setTool('select');
      store.setSelectedIds([created.id]);
      store.setEditingId(created.id);
      return;
    }

    // Geo tool
    if (store.tool === 'geo') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const created = store.createGeoShape(worldPt.x, worldPt.y, 4, 4);
      store.setSelectedIds([created.id]);
      dragRef.current = {
        kind: 'create-geo',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: created.id,
      };
      return;
    }

    // Frame tool
    if (store.tool === 'frame') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const created = store.createFrameShape(worldPt.x, worldPt.y, 4, 4);
      store.setSelectedIds([created.id]);
      dragRef.current = {
        kind: 'create-frame',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: created.id,
      };
      return;
    }

    // Arrow tool (with live binding detection!)
    if (store.tool === 'arrow') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const startHit = findBindableTarget(worldPt, store.records, store.activePageId);
      const startBinding = startHit
        ? { toId: startHit.shape.id, normalizedAnchor: startHit.normalizedAnchor }
        : null;
      const created = store.createArrowShape(worldPt, { x: worldPt.x + 2, y: worldPt.y + 2 }, {
        start: startBinding,
      });
      store.setSelectedIds([created.id]);
      setSnapTargetId(startHit?.shape.id ?? null);
      dragRef.current = {
        kind: 'create-arrow',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: created.id,
        startBinding,
      };
      return;
    }

    // Line tool
    if (store.tool === 'line') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const created = store.createLineShape(worldPt, { x: worldPt.x + 2, y: worldPt.y + 2 });
      store.setSelectedIds([created.id]);
      dragRef.current = {
        kind: 'create-line',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: created.id,
      };
      return;
    }

    // Draw tool (freehand stroke)
    if (store.tool === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const created = store.createDrawShape(worldPt);
      store.setSelectedIds([]);
      dragRef.current = {
        kind: 'draw',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: created.id,
      };
      return;
    }

    // Eraser tool
    if (store.tool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const erased = new Set<string>();
      const hit = hitTestPoint(worldPt, store.records, store.activePageId, store.camera.z);
      if (hit && !hit.isLocked) erased.add(hit.id);
      setEraserTrail([worldPt]);
      dragRef.current = {
        kind: 'erase',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        erasedIds: erased,
      };
      return;
    }

    // Select tool
    const hit = hitTestPoint(worldPt, store.records, store.activePageId, store.camera.z);
    if (hit) {
      e.currentTarget.setPointerCapture(e.pointerId);
      let nextSelected = store.selectedIds;
      if (e.shiftKey) {
        if (nextSelected.includes(hit.id)) {
          nextSelected = nextSelected.filter((id) => id !== hit.id);
        } else {
          nextSelected = [...nextSelected, hit.id];
        }
        store.setSelectedIds(nextSelected);
      } else if (!nextSelected.includes(hit.id)) {
        nextSelected = [hit.id];
        store.setSelectedIds(nextSelected);
      }

      if (!hit.isLocked && nextSelected.length > 0) {
        dragRef.current = {
          kind: 'move',
          startScreen: screenPt,
          startWorld: worldPt,
          lastScreen: screenPt,
          lastWorld: worldPt,
          moved: false,
          historyPushed: false,
        };
      }
      return;
    }

    // Clicked empty canvas -> marquee select
    if (!e.shiftKey) {
      store.setSelectedIds([]);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setMarquee({ x: worldPt.x, y: worldPt.y, w: 0, h: 0 });
    dragRef.current = {
      kind: 'marquee',
      startScreen: screenPt,
      startWorld: worldPt,
      lastScreen: screenPt,
      lastWorld: worldPt,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    const store = useCanvasStore.getState();
    const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
    const worldPt = screenToWorld(screenPt, store.camera);

    if (drag.kind === 'pan') {
      store.panBy(screenPt.x - drag.lastScreen.x, screenPt.y - drag.lastScreen.y);
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'marquee') {
      const x = Math.min(drag.startWorld.x, worldPt.x);
      const y = Math.min(drag.startWorld.y, worldPt.y);
      const w = Math.abs(worldPt.x - drag.startWorld.x);
      const h = Math.abs(worldPt.y - drag.startWorld.y);
      const rect = { x, y, w, h };
      setMarquee(rect);
      if (w > 4 || h > 4) {
        store.setSelectedIds(getShapesInMarquee(rect, store.records, store.activePageId));
      }
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'move') {
      const dx = worldPt.x - drag.lastWorld.x;
      const dy = worldPt.y - drag.lastWorld.y;
      if (
        !drag.moved &&
        Math.hypot(screenPt.x - drag.startScreen.x, screenPt.y - drag.startScreen.y) < 3
      ) {
        return;
      }
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      drag.moved = true;

      // Compute optional smart alignment snap guides
      const selShapes = store.selectedIds
        .map((id) => store.records[id])
        .filter((r): r is TLShapeRecord => Boolean(r && r.typeName === 'shape'));
      const union = getUnionBounds(
        selShapes.map((s) => getShapeWorldBounds(s, store.records))
      );

      let adjDx = dx;
      let adjDy = dy;
      if (union && store.snapEnabled && !e.altKey) {
        const selSet = new Set(store.selectedIds);
        const otherBounds = getPageShapesInOrder(store.records, store.activePageId)
          .filter((s) => !selSet.has(s.id) && s.type !== 'group' && s.type !== 'arrow')
          .map((s) => getShapeWorldBounds(s, store.records));
        const tentative: Rect = {
          x: union.x + dx,
          y: union.y + dy,
          w: union.w,
          h: union.h,
        };
        const snap = snapDeltaToShapesOrGrid(
          tentative,
          otherBounds,
          1,
          true,
          store.camera.z
        );
        if (snap.guides.length > 0) {
          adjDx += snap.dx;
          adjDy += snap.dy;
        }
        store.setSnapGuides(snap.guides);
      } else {
        store.setSnapGuides([]);
      }

      store.moveShapes(store.selectedIds, adjDx, adjDy, false);
      drag.lastScreen = screenPt;
      drag.lastWorld = { x: drag.lastWorld.x + adjDx, y: drag.lastWorld.y + adjDy };
      return;
    }

    if ((drag.kind === 'create-geo' || drag.kind === 'create-frame') && drag.shapeId) {
      const x = Math.min(drag.startWorld.x, worldPt.x);
      const y = Math.min(drag.startWorld.y, worldPt.y);
      let w = Math.abs(worldPt.x - drag.startWorld.x);
      let h = Math.abs(worldPt.y - drag.startWorld.y);
      if (e.shiftKey) {
        const side = Math.max(w, h);
        w = side;
        h = side;
      }
      store.resizeShape(drag.shapeId, { x, y, w: Math.max(8, w), h: Math.max(8, h) });
      drag.moved = w > 8 || h > 8;
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'create-arrow' && drag.shapeId) {
      const arrowId = drag.shapeId;
      const target = findBindableTarget(worldPt, store.records, store.activePageId, arrowId);
      setSnapTargetId(target?.shape.id ?? null);

      store.mutateRecords((draft) => {
        const arrow = draft[arrowId] as TLArrowShape | undefined;
        if (!arrow) return;
        arrow.props.end = {
          x: worldPt.x - arrow.x,
          y: worldPt.y - arrow.y,
        };
        // Remove previous end binding
        for (const [key, rec] of Object.entries(draft)) {
          if (
            rec.typeName === 'binding' &&
            (rec as TLBindingRecord).fromId === arrowId &&
            (rec as TLBindingRecord).props.terminal === 'end'
          ) {
            delete draft[key];
          }
        }
        if (target && target.shape.id !== drag.startBinding?.toId) {
          const bId = `binding:${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
          const b: TLBindingRecord = {
            id: bId,
            typeName: 'binding',
            type: 'arrow',
            fromId: arrowId,
            toId: target.shape.id,
            props: {
              terminal: 'end',
              normalizedAnchor: target.normalizedAnchor,
              isExact: false,
              isPrecise: true,
              snap: 'none',
            },
            meta: {},
          };
          draft[bId] = b;
        }
      });
      drag.moved = Math.hypot(worldPt.x - drag.startWorld.x, worldPt.y - drag.startWorld.y) > 8;
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'create-line' && drag.shapeId) {
      const lineId = drag.shapeId;
      store.mutateRecords((draft) => {
        const line = draft[lineId] as TLLineShape | undefined;
        if (!line) return;
        const pts = getSortedLinePoints(line.props.points);
        const last = pts[pts.length - 1];
        if (!last) return;
        line.props.points[last.id] = {
          ...last,
          x: worldPt.x - line.x,
          y: worldPt.y - line.y,
        };
      });
      drag.moved = Math.hypot(worldPt.x - drag.startWorld.x, worldPt.y - drag.startWorld.y) > 8;
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'draw' && drag.shapeId) {
      const drawId = drag.shapeId;
      const dist = Math.hypot(worldPt.x - drag.lastWorld.x, worldPt.y - drag.lastWorld.y);
      if (dist < 1.5 / Math.max(0.25, store.camera.z)) return;
      store.mutateRecords((draft) => {
        const shape = draft[drawId] as TLDrawShape | undefined;
        if (!shape) return;
        const seg = shape.props.segments[0];
        if (seg && Array.isArray(seg.points)) {
          seg.points.push({
            x: Number((worldPt.x - shape.x).toFixed(2)),
            y: Number((worldPt.y - shape.y).toFixed(2)),
            z: e.pressure > 0 ? Number(e.pressure.toFixed(2)) : 0.5,
          });
        }
      });
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'erase' && drag.erasedIds) {
      const hit = hitTestPoint(worldPt, store.records, store.activePageId, store.camera.z);
      if (hit && !hit.isLocked) {
        drag.erasedIds.add(hit.id);
      }
      setEraserTrail((prev) => [...prev.slice(-18), worldPt]);
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'resize' && drag.shapeId && drag.handle && drag.initialBounds) {
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      const b = drag.initialBounds;
      const dx = worldPt.x - drag.startWorld.x;
      const dy = worldPt.y - drag.startWorld.y;
      let x = b.x;
      let y = b.y;
      let w = b.w;
      let h = b.h;

      if (drag.handle.includes('e')) w = Math.max(20, b.w + dx);
      if (drag.handle.includes('s')) h = Math.max(20, b.h + dy);
      if (drag.handle.includes('w')) {
        const nextW = Math.max(20, b.w - dx);
        x = b.x + (b.w - nextW);
        w = nextW;
      }
      if (drag.handle.includes('n')) {
        const nextH = Math.max(20, b.h - dy);
        y = b.y + (b.h - nextH);
        h = nextH;
      }
      store.resizeShape(drag.shapeId, { x, y, w, h });
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'rotate' && drag.shapeId && drag.initialCenter) {
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      const angle =
        Math.atan2(worldPt.y - drag.initialCenter.y, worldPt.x - drag.initialCenter.x) +
        Math.PI / 2;
      const snapped = e.shiftKey
        ? Math.round(angle / (Math.PI / 12)) * (Math.PI / 12)
        : angle;
      store.rotateShape(drag.shapeId, snapped);
      drag.lastScreen = screenPt;
      drag.lastWorld = worldPt;
      return;
    }

    if (drag.kind === 'arrow-handle' && drag.shapeId && drag.arrowTerminal) {
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      const arrowId = drag.shapeId;
      const terminal = drag.arrowTerminal;
      const target = findBindableTarget(worldPt, store.records, store.activePageId, arrowId);
      setSnapTargetId(target?.shape.id ?? null);

      store.mutateRecords((draft) => {
        const arrow = draft[arrowId] as TLArrowShape | undefined;
        if (!arrow) return;
        const origin = getShapeWorldOrigin(arrow, draft);
        arrow.props[terminal] = {
          x: worldPt.x - origin.x,
          y: worldPt.y - origin.y,
        };
        for (const [key, rec] of Object.entries(draft)) {
          if (
            rec.typeName === 'binding' &&
            (rec as TLBindingRecord).fromId === arrowId &&
            (rec as TLBindingRecord).props.terminal === terminal
          ) {
            delete draft[key];
          }
        }
        if (target) {
          const bId = `binding:${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
          draft[bId] = {
            id: bId,
            typeName: 'binding',
            type: 'arrow',
            fromId: arrowId,
            toId: target.shape.id,
            props: {
              terminal,
              normalizedAnchor: target.normalizedAnchor,
              isExact: false,
              isPrecise: true,
              snap: 'none',
            },
            meta: {},
          } as TLBindingRecord;
        }
      });
      return;
    }

    if (drag.kind === 'arrow-bend' && drag.shapeId) {
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      const arrowId = drag.shapeId;
      store.mutateRecords((draft) => {
        const arrow = draft[arrowId] as TLArrowShape | undefined;
        if (!arrow) return;
        const resolved = resolveArrowGeometry(arrow, draft);
        const dx = resolved.end.x - resolved.start.x;
        const dy = resolved.end.y - resolved.start.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;
        const midX = (resolved.start.x + resolved.end.x) / 2;
        const midY = (resolved.start.y + resolved.end.y) / 2;
        const bend = (worldPt.x - midX) * nx + (worldPt.y - midY) * ny;
        arrow.props.bend = Math.abs(bend) < 6 ? 0 : Math.round(bend);
      });
      return;
    }

    if (drag.kind === 'line-point' && drag.shapeId && drag.linePointId) {
      if (!drag.historyPushed) {
        store.pushHistorySnapshot();
        drag.historyPushed = true;
      }
      const lineId = drag.shapeId;
      const ptId = drag.linePointId;
      store.mutateRecords((draft) => {
        const line = draft[lineId] as TLLineShape | undefined;
        if (!line || !line.props.points[ptId]) return;
        const origin = getShapeWorldOrigin(line, draft);
        line.props.points[ptId] = {
          ...line.props.points[ptId],
          x: worldPt.x - origin.x,
          y: worldPt.y - origin.y,
        };
      });
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;

    const store = useCanvasStore.getState();
    store.setSnapGuides([]);
    setMarquee(null);
    setSnapTargetId(null);

    if (drag.kind === 'move' && drag.moved) {
      store.reparentShapesToFrames(store.selectedIds);
    }

    if (drag.kind === 'create-geo' && drag.shapeId) {
      if (!drag.moved) {
        store.resizeShape(drag.shapeId, {
          x: drag.startWorld.x - 80,
          y: drag.startWorld.y - 55,
          w: 160,
          h: 110,
        });
      }
      store.setTool('select');
    }

    if (drag.kind === 'create-frame' && drag.shapeId) {
      if (!drag.moved) {
        store.resizeShape(drag.shapeId, {
          x: drag.startWorld.x - 200,
          y: drag.startWorld.y - 140,
          w: 400,
          h: 280,
        });
      }
      store.setTool('select');
    }

    if (drag.kind === 'create-arrow' && drag.shapeId) {
      if (!drag.moved) {
        store.mutateRecords((draft) => {
          const arrow = draft[drag.shapeId!] as TLArrowShape | undefined;
          if (arrow) arrow.props.end = { x: 140, y: 0 };
        });
      }
      store.setTool('select');
    }

    if (drag.kind === 'create-line' && drag.shapeId) {
      if (!drag.moved) {
        store.mutateRecords((draft) => {
          const line = draft[drag.shapeId!] as TLLineShape | undefined;
          if (!line) return;
          const pts = getSortedLinePoints(line.props.points);
          const last = pts[pts.length - 1];
          if (last) line.props.points[last.id] = { ...last, x: 140, y: 0 };
        });
      }
      store.setTool('select');
    }

    if (drag.kind === 'draw' && drag.shapeId) {
      store.mutateRecords((draft) => {
        const s = draft[drag.shapeId!] as TLDrawShape | undefined;
        if (s) s.props.isComplete = true;
      });
    }

    if (drag.kind === 'erase') {
      if (drag.erasedIds && drag.erasedIds.size > 0) {
        store.deleteIds(Array.from(drag.erasedIds));
      }
      setEraserTrail([]);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const store = useCanvasStore.getState();
    const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
    const worldPt = screenToWorld(screenPt, store.camera);
    const hit = hitTestPoint(worldPt, store.records, store.activePageId, store.camera.z, {
      includeGroups: false,
    });

    if (hit) {
      if (hit.isLocked) return;
      if (
        hit.type === 'text' ||
        hit.type === 'note' ||
        hit.type === 'geo' ||
        hit.type === 'arrow' ||
        hit.type === 'frame'
      ) {
        store.setSelectedIds([hit.id]);
        store.setEditingId(hit.id);
      }
      return;
    }

    // Double-click empty canvas -> quick create text
    if (store.tool === 'select') {
      const created = store.createTextShape(worldPt.x, worldPt.y, '');
      store.setSelectedIds([created.id]);
      store.setEditingId(created.id);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith('image/')
    );
    if (!file) return;
    const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
    const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
    void onUploadImageFile(file, worldPt);
  };

  // Start handle drag helpers (useCallback keeps them cleanly recognized as event handlers)
  const startResizeDrag = useCallback(
    (
      e: ReactPointerEvent,
      shapeId: string,
      handle: ResizeHandle,
      bounds: Rect
    ) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
      const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
      dragRef.current = {
        kind: 'resize',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId,
        handle,
        initialBounds: bounds,
      };
    },
    [getLocalScreenPoint]
  );

  const startRotateDrag = useCallback(
    (e: ReactPointerEvent, shape: TLShapeRecord, bounds: Rect) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
      const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
      dragRef.current = {
        kind: 'rotate',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId: shape.id,
        initialRotation: shape.rotation || 0,
        initialCenter: { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 },
      };
    },
    [getLocalScreenPoint]
  );

  const startArrowHandleDrag = useCallback(
    (e: ReactPointerEvent, shapeId: string, terminal: 'start' | 'end') => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
      const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
      dragRef.current = {
        kind: 'arrow-handle',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId,
        arrowTerminal: terminal,
      };
    },
    [getLocalScreenPoint]
  );

  const startArrowBendDrag = useCallback(
    (e: ReactPointerEvent, shapeId: string) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
      const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
      dragRef.current = {
        kind: 'arrow-bend',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId,
      };
    },
    [getLocalScreenPoint]
  );

  const startLinePointDrag = useCallback(
    (e: ReactPointerEvent, shapeId: string, pointId: string) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      const screenPt = getLocalScreenPoint(e.clientX, e.clientY);
      const worldPt = screenToWorld(screenPt, useCanvasStore.getState().camera);
      dragRef.current = {
        kind: 'line-point',
        startScreen: screenPt,
        startWorld: worldPt,
        lastScreen: screenPt,
        lastWorld: worldPt,
        shapeId,
        linePointId: pointId,
      };
    },
    [getLocalScreenPoint]
  );

  const addLineMidpointAndDrag = useCallback(
    (
      e: ReactPointerEvent,
      line: TLLineShape,
      leftIndex: string,
      rightIndex: string,
      midWorld: TLVec
    ) => {
      e.stopPropagation();
      const store = useCanvasStore.getState();
      const newKey = generateKeyBetween(leftIndex, rightIndex);
      const origin = getShapeWorldOrigin(line, store.records);
      store.mutateRecords(
        (draft) => {
          const target = draft[line.id] as TLLineShape | undefined;
          if (!target) return;
          target.props.points[newKey] = {
            id: newKey,
            index: newKey,
            x: midWorld.x - origin.x,
            y: midWorld.y - origin.y,
          };
        },
        { recordHistory: true }
      );
      startLinePointDrag(e, line.id, newKey);
    },
    [startLinePointDrag]
  );

  // Selection geometry
  const selectedShapes = selectedIds
    .map((id) => records[id])
    .filter((r): r is TLShapeRecord => Boolean(r && r.typeName === 'shape'));
  const singleSelected = selectedShapes.length === 1 ? selectedShapes[0] : null;
  const selectionUnion = getUnionBounds(
    selectedShapes.map((s) => getShapeWorldBounds(s, records))
  );

  const selectedArrowData =
    singleSelected && singleSelected.type === 'arrow' && !singleSelected.isLocked
      ? {
          arrow: singleSelected as TLArrowShape,
          resolved: resolveArrowGeometry(singleSelected as TLArrowShape, records),
          bindings: getArrowBindings(singleSelected.id, records),
        }
      : null;

  const selectedLineData =
    singleSelected && singleSelected.type === 'line' && !singleSelected.isLocked
      ? {
          line: singleSelected as TLLineShape,
          origin: getShapeWorldOrigin(singleSelected as TLLineShape, records),
          pts: getSortedLinePoints((singleSelected as TLLineShape).props.points),
        }
      : null;

  const resizeHandleList: Array<{
    id: ResizeHandle;
    x: number;
    y: number;
    cursor: string;
  }> =
    selectionUnion &&
    singleSelected &&
    !singleSelected.isLocked &&
    singleSelected.type !== 'group' &&
    singleSelected.type !== 'arrow' &&
    singleSelected.type !== 'line'
      ? [
          { id: 'nw', x: selectionUnion.x, y: selectionUnion.y, cursor: 'nwse-resize' },
          {
            id: 'n',
            x: selectionUnion.x + selectionUnion.w / 2,
            y: selectionUnion.y,
            cursor: 'ns-resize',
          },
          {
            id: 'ne',
            x: selectionUnion.x + selectionUnion.w,
            y: selectionUnion.y,
            cursor: 'nesw-resize',
          },
          {
            id: 'e',
            x: selectionUnion.x + selectionUnion.w,
            y: selectionUnion.y + selectionUnion.h / 2,
            cursor: 'ew-resize',
          },
          {
            id: 'se',
            x: selectionUnion.x + selectionUnion.w,
            y: selectionUnion.y + selectionUnion.h,
            cursor: 'nwse-resize',
          },
          {
            id: 's',
            x: selectionUnion.x + selectionUnion.w / 2,
            y: selectionUnion.y + selectionUnion.h,
            cursor: 'ns-resize',
          },
          {
            id: 'sw',
            x: selectionUnion.x,
            y: selectionUnion.y + selectionUnion.h,
            cursor: 'nesw-resize',
          },
          {
            id: 'w',
            x: selectionUnion.x,
            y: selectionUnion.y + selectionUnion.h / 2,
            cursor: 'ew-resize',
          },
        ]
      : [];

  // Editing shape layout
  const editingShape = editingId
    ? (records[editingId] as TLShapeRecord | undefined)
    : undefined;

  // Dynamic dot grid spacing
  const baseGridStep = 24;
  const scaledGrid = Math.max(12, baseGridStep * camera.z);
  const gridOffsetX = ((camera.x * camera.z) % scaledGrid + scaledGrid) % scaledGrid;
  const gridOffsetY = ((camera.y * camera.z) % scaledGrid + scaledGrid) % scaledGrid;

  const cursorClass = spaceCursor || tool === 'hand'
    ? 'cursor-grab active:cursor-grabbing'
    : tool === 'select'
    ? 'cursor-default'
    : tool === 'text'
    ? 'cursor-text'
    : 'cursor-crosshair';

  const renderShapeSvg = (shape: TLShapeRecord) => {
    if (shape.type === 'group') return null;

    if (shape.type === 'arrow') {
      const arrow = shape as TLArrowShape;
      const swatch = getColorSwatch(arrow.props.color, theme);
      const strokeW = STROKE_WIDTH_BY_SIZE[arrow.props.size] ?? 3.5;
      const dashArray = getStrokeDashArray(arrow.props.dash, strokeW);
      const resolved = resolveArrowGeometry(arrow, records);
      const label = readShapeText(arrow.props as Record<string, unknown>);
      const isEditing = editingId === arrow.id;

      return (
        <g key={arrow.id} opacity={arrow.opacity} data-shape-id={arrow.id} data-shape-type="arrow">
          <path
            d={resolved.path}
            fill="none"
            stroke={swatch.solid}
            strokeWidth={strokeW}
            strokeDasharray={dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {renderArrowhead(
            arrow.props.arrowheadStart,
            resolved.start,
            resolved.startAngle + Math.PI,
            swatch.solid,
            strokeW,
            `${arrow.id}-start`
          )}
          {renderArrowhead(
            arrow.props.arrowheadEnd,
            resolved.end,
            resolved.endAngle,
            swatch.solid,
            strokeW,
            `${arrow.id}-end`
          )}
          {label && !isEditing && (
            <g transform={`translate(${resolved.mid.x.toFixed(2)}, ${resolved.mid.y.toFixed(2)})`}>
              <rect
                x={-(label.length * 4.5 + 10)}
                y={-13}
                width={label.length * 9 + 20}
                height={26}
                rx={6}
                fill="var(--window)"
                stroke="var(--hairline)"
                strokeWidth={1}
              />
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fill={swatch.solid}
                fontSize={Math.max(13, (FONT_SIZE_BY_SIZE[arrow.props.size] ?? 20) * 0.72)}
                style={{ fontFamily: FONT_FAMILY_BY_TOKEN[arrow.props.font] }}
              >
                {label}
              </text>
            </g>
          )}
        </g>
      );
    }

    const { x, y, rotation } = getShapeWorldTransform(shape, records);
    const rotDeg = ((rotation || 0) * 180) / Math.PI;
    const groupTransform = rotDeg
      ? `translate(${x.toFixed(2)}, ${y.toFixed(2)}) rotate(${rotDeg.toFixed(2)})`
      : `translate(${x.toFixed(2)}, ${y.toFixed(2)})`;

    if (shape.type === 'frame') {
      const frame = shape as TLFrameShape;
      const swatch = getColorSwatch(frame.props.color || 'black', theme);
      const isEditing = editingId === frame.id;
      return (
        <g
          key={frame.id}
          transform={groupTransform}
          opacity={frame.opacity}
          data-shape-id={frame.id}
          data-shape-type="frame"
        >
          {!isEditing && (
            <text
              x={4}
              y={-9}
              fill="var(--text-2)"
              fontSize={12}
              fontWeight={500}
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              {frame.props.name || 'Frame'}
            </text>
          )}
          <rect
            x={0}
            y={0}
            width={frame.props.w}
            height={frame.props.h}
            rx={10}
            fill={theme === 'space' ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.02)'}
            stroke={swatch.solid}
            strokeOpacity={0.38}
            strokeWidth={1.5}
          />
        </g>
      );
    }

    if (shape.type === 'geo') {
      const geo = shape as TLGeoShape;
      const swatch = getColorSwatch(geo.props.color, theme);
      const strokeW = STROKE_WIDTH_BY_SIZE[geo.props.size] ?? 3.5;
      const dashArray = getStrokeDashArray(geo.props.dash, strokeW);
      const w = Math.max(4, geo.props.w);
      const h = Math.max(4, geo.props.h + (geo.props.growY || 0));
      const d = getGeoPath(geo.props.geo, w, h);
      const fillVal =
        geo.props.fill === 'solid'
          ? swatch.solid
          : geo.props.fill === 'semi'
          ? swatch.semi
          : geo.props.fill === 'pattern'
          ? `url(#hatch-${geo.props.color})`
          : 'none';
      const label = readShapeText(geo.props as Record<string, unknown>);
      const isEditing = editingId === geo.id;
      const labelColor =
        geo.props.fill === 'solid'
          ? theme === 'space' && geo.props.color === 'black'
            ? '#0a0a0a'
            : '#ffffff'
          : swatch.solid;
      const fontSize = (FONT_SIZE_BY_SIZE[geo.props.size] ?? 22) * (geo.props.scale || 1);

      return (
        <g
          key={geo.id}
          transform={groupTransform}
          opacity={geo.opacity}
          data-shape-id={geo.id}
          data-shape-type="geo"
        >
          <path
            d={d}
            fill={fillVal}
            stroke={swatch.solid}
            strokeWidth={strokeW}
            strokeDasharray={dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {geo.props.geo === 'x-box' && (
            <path
              d={`M ${w * 0.22} ${h * 0.22} L ${w * 0.78} ${h * 0.78} M ${w * 0.78} ${h * 0.22} L ${w * 0.22} ${h * 0.78}`}
              fill="none"
              stroke={labelColor}
              strokeWidth={strokeW}
              strokeLinecap="round"
            />
          )}
          {geo.props.geo === 'check-box' && (
            <path
              d={`M ${w * 0.24} ${h * 0.52} L ${w * 0.44} ${h * 0.72} L ${w * 0.78} ${h * 0.30}`}
              fill="none"
              stroke={labelColor}
              strokeWidth={strokeW}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {label && !isEditing && (
            <foreignObject x={8} y={8} width={Math.max(1, w - 16)} height={Math.max(1, h - 16)}>
              <div
                className="flex h-full w-full flex-col items-center justify-center overflow-hidden break-words whitespace-pre-wrap leading-snug"
                style={{
                  color: labelColor,
                  fontSize: `${fontSize}px`,
                  fontFamily: FONT_FAMILY_BY_TOKEN[geo.props.font],
                  textAlign:
                    geo.props.align === 'start'
                      ? 'left'
                      : geo.props.align === 'end'
                      ? 'right'
                      : 'center',
                }}
              >
                {renderRichTextContent(geo.props as Record<string, unknown>, theme)}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (shape.type === 'note') {
      const note = shape as TLNoteShape;
      const swatch = getColorSwatch(note.props.color, theme);
      const bounds = getShapeLocalBounds(note, records);
      const text = readShapeText(note.props as Record<string, unknown>);
      const isEditing = editingId === note.id;
      const fontSize = (FONT_SIZE_BY_SIZE[note.props.size] ?? 20) * (note.props.scale || 1) * 0.86;

      return (
        <g
          key={note.id}
          transform={groupTransform}
          opacity={note.opacity}
          data-shape-id={note.id}
          data-shape-type="note"
        >
          <rect
            x={2}
            y={6}
            width={bounds.w - 4}
            height={bounds.h}
            rx={7}
            fill="rgba(0,0,0,0.16)"
          />
          <rect
            x={0}
            y={0}
            width={bounds.w}
            height={bounds.h}
            rx={6}
            fill={swatch.noteBg}
          />
          {!isEditing && (
            <foreignObject x={14} y={14} width={bounds.w - 28} height={bounds.h - 28}>
              <div
                className="flex h-full w-full items-center justify-center overflow-hidden break-words whitespace-pre-wrap leading-snug"
                style={{
                  color: swatch.noteText,
                  fontSize: `${fontSize}px`,
                  fontFamily: FONT_FAMILY_BY_TOKEN[note.props.font],
                  textAlign:
                    note.props.align === 'start'
                      ? 'left'
                      : note.props.align === 'end'
                      ? 'right'
                      : 'center',
                }}
              >
                {text || (
                  <span style={{ opacity: 0.35, fontSize: '13px' }}>double-click</span>
                )}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (shape.type === 'text') {
      const t = shape as TLTextShape;
      const swatch = getColorSwatch(t.props.color, theme);
      const scale = t.props.scale || 1;
      const unscaledFontSize = FONT_SIZE_BY_SIZE[t.props.size] ?? 24;
      const bounds = getShapeLocalBounds(t, records);
      const unscaledW = Math.max(16, bounds.w / scale);
      const unscaledH = Math.max(unscaledFontSize * 1.4, bounds.h / scale);
      const isEditing = editingId === t.id;

      return (
        <g
          key={t.id}
          transform={groupTransform}
          opacity={t.opacity}
          data-shape-id={t.id}
          data-shape-type="text"
        >
          {!isEditing && (
            <g transform={scale !== 1 ? `scale(${scale.toFixed(6)})` : undefined}>
              <foreignObject
                x={0}
                y={0}
                width={unscaledW + 12}
                height={unscaledH + 16}
                style={{ overflow: 'visible' }}
              >
                <div
                  style={{
                    width: `${unscaledW}px`,
                    color: swatch.solid,
                    fontSize: `${unscaledFontSize}px`,
                    lineHeight: 1.35,
                    fontWeight: 500,
                    fontFamily: FONT_FAMILY_BY_TOKEN[t.props.font],
                    whiteSpace: t.props.autoSize ? 'pre' : 'pre-wrap',
                    overflowWrap: t.props.autoSize ? 'normal' : 'break-word',
                    textAlign:
                      t.props.textAlign === 'start'
                        ? 'left'
                        : t.props.textAlign === 'end'
                        ? 'right'
                        : 'center',
                  }}
                >
                  {renderRichTextContent(t.props as Record<string, unknown>, theme)}
                </div>
              </foreignObject>
            </g>
          )}
        </g>
      );
    }

    if (shape.type === 'line') {
      const line = shape as TLLineShape;
      const swatch = getColorSwatch(line.props.color, theme);
      const strokeW = STROKE_WIDTH_BY_SIZE[line.props.size] ?? 3.5;
      const dashArray = getStrokeDashArray(line.props.dash, strokeW);
      const d = buildLinePath(line.props.points, line.props.spline);
      return (
        <g
          key={line.id}
          transform={groupTransform}
          opacity={line.opacity}
          data-shape-id={line.id}
          data-shape-type="line"
        >
          <path
            d={d}
            fill="none"
            stroke={swatch.solid}
            strokeWidth={strokeW}
            strokeDasharray={dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (shape.type === 'draw') {
      const draw = shape as TLDrawShape;
      const swatch = getColorSwatch(draw.props.color, theme);
      const strokeW = STROKE_WIDTH_BY_SIZE[draw.props.size] ?? 3.5;
      const dashArray = getStrokeDashArray(draw.props.dash, strokeW);
      const d = buildDrawPath(draw.props.segments, draw.props.isClosed);
      const sx = draw.props.scaleX ?? 1;
      const sy = draw.props.scaleY ?? 1;
      const fillVal =
        draw.props.isClosed && draw.props.fill !== 'none'
          ? draw.props.fill === 'solid'
            ? swatch.solid
            : swatch.semi
          : 'none';
      return (
        <g
          key={draw.id}
          transform={`${groupTransform} scale(${sx}, ${sy})`}
          opacity={draw.opacity}
          data-shape-id={draw.id}
          data-shape-type="draw"
        >
          {d && (
            <path
              d={d}
              fill={fillVal}
              stroke={swatch.solid}
              strokeWidth={strokeW}
              strokeDasharray={dashArray}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      );
    }

    if (shape.type === 'image') {
      const img = shape as TLImageShape;
      const asset = img.props.assetId ? assets[img.props.assetId] : null;
      const safeSrc = isSafeImageSrc(asset?.props?.src) ? asset!.props.src! : null;
      const flipTransform =
        img.props.flipX || img.props.flipY
          ? `translate(${img.props.flipX ? img.props.w : 0}, ${img.props.flipY ? img.props.h : 0}) scale(${img.props.flipX ? -1 : 1}, ${img.props.flipY ? -1 : 1})`
          : undefined;
      const crop = img.props.crop;
      const clipId = `img-crop-${img.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      let imgX = 0;
      let imgY = 0;
      let imgW = img.props.w;
      let imgH = img.props.h;

      if (crop && crop.topLeft && crop.bottomRight) {
        const cw = Math.max(0.01, crop.bottomRight.x - crop.topLeft.x);
        const ch = Math.max(0.01, crop.bottomRight.y - crop.topLeft.y);
        imgW = img.props.w / cw;
        imgH = img.props.h / ch;
        imgX = -crop.topLeft.x * imgW;
        imgY = -crop.topLeft.y * imgH;
      }

      return (
        <g
          key={img.id}
          transform={groupTransform}
          opacity={img.opacity}
          data-shape-id={img.id}
          data-shape-type="image"
        >
          {crop && (
            <defs>
              <clipPath id={clipId}>
                {crop.isCircle ? (
                  <ellipse
                    cx={img.props.w / 2}
                    cy={img.props.h / 2}
                    rx={img.props.w / 2}
                    ry={img.props.h / 2}
                  />
                ) : (
                  <rect x={0} y={0} width={img.props.w} height={img.props.h} />
                )}
              </clipPath>
            </defs>
          )}
          <g transform={flipTransform} clipPath={crop ? `url(#${clipId})` : undefined}>
            {safeSrc ? (
              <image
                href={safeSrc}
                x={imgX}
                y={imgY}
                width={imgW}
                height={imgH}
                preserveAspectRatio="none"
              />
            ) : (
              <rect
                x={0}
                y={0}
                width={img.props.w}
                height={img.props.h}
                rx={6}
                fill="var(--row)"
                stroke="var(--glass-edge)"
                strokeWidth={1.5}
              />
            )}
          </g>
        </g>
      );
    }

    return null;
  };

  // Compute inline textarea screen position when editing a shape
  const inlineEditorOverlay = (() => {
    if (!editingShape) return null;
    const isFrame = editingShape.type === 'frame';
    const isArrow = editingShape.type === 'arrow';

    let worldBox: Rect;
    if (isArrow) {
      const resolved = resolveArrowGeometry(editingShape as TLArrowShape, records);
      worldBox = { x: resolved.mid.x - 80, y: resolved.mid.y - 18, w: 160, h: 36 };
    } else if (isFrame) {
      const origin = getShapeWorldOrigin(editingShape, records);
      worldBox = { x: origin.x, y: origin.y - 28, w: 180, h: 24 };
    } else {
      worldBox = getShapeWorldBounds(editingShape, records);
    }

    const left = (worldBox.x + camera.x) * camera.z;
    const top = (worldBox.y + camera.y) * camera.z;
    const width = Math.max(96, worldBox.w * camera.z);
    const height = Math.max(32, worldBox.h * camera.z);

    const currentText = isFrame
      ? (editingShape as TLFrameShape).props.name
      : readShapeText(editingShape.props as Record<string, unknown>);

    const p = editingShape.props as Record<string, unknown>;
    const fontToken = (typeof p.font === 'string' ? p.font : 'sans') as keyof typeof FONT_FAMILY_BY_TOKEN;
    const sizeToken = (typeof p.size === 'string' ? p.size : 'm') as keyof typeof FONT_SIZE_BY_SIZE;
    const colorToken = (typeof p.color === 'string' ? p.color : 'black') as Parameters<typeof getColorSwatch>[0];
    const swatch = getColorSwatch(colorToken, theme);
    const fontSize = isFrame
      ? 12 * camera.z
      : (FONT_SIZE_BY_SIZE[sizeToken] ?? 22) * camera.z * (editingShape.type === 'note' ? 0.86 : 1);

    const textColor =
      editingShape.type === 'note'
        ? swatch.noteText
        : editingShape.type === 'geo' && p.fill === 'solid'
        ? theme === 'space' && colorToken === 'black'
          ? '#0a0a0a'
          : '#ffffff'
        : isFrame
        ? 'var(--text-1)'
        : swatch.solid;

    return (
      <textarea
        ref={editTextareaRef}
        aria-label="Edit shape text"
        value={currentText}
        onChange={(e) => useCanvasStore.getState().updateShapeText(editingShape.id, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
            e.preventDefault();
            useCanvasStore.getState().setEditingId(null);
          }
          if (isFrame && e.key === 'Enter') {
            e.preventDefault();
            useCanvasStore.getState().setEditingId(null);
          }
        }}
        onBlur={() => useCanvasStore.getState().setEditingId(null)}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute z-30 resize-none rounded-md border border-[var(--accent)] bg-transparent p-2 outline-none"
        style={{
          left,
          top,
          width,
          height,
          fontSize: `${Math.max(11, fontSize)}px`,
          fontFamily: isFrame ? 'var(--font-sans)' : FONT_FAMILY_BY_TOKEN[fontToken],
          color: textColor,
          textAlign: editingShape.type === 'text' || isFrame ? 'left' : 'center',
          backgroundColor: isArrow || isFrame ? 'var(--window)' : 'transparent',
        }}
      />
    );
  })();

  const worldTransform = `translate(${(camera.x * camera.z).toFixed(2)}, ${(camera.y * camera.z).toFixed(2)}) scale(${camera.z.toFixed(4)})`;

  return (
    <div
      ref={containerRef}
      data-testid="canvas-surface"
      data-shape-count={orderedShapes.length}
      data-tool={tool}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className={`relative h-full w-full touch-none select-none overflow-hidden ${cursorClass}`}
      style={{
        backgroundImage: gridVisible
          ? `radial-gradient(circle, ${
              theme === 'space' ? 'rgba(255,255,255,0.13)' : 'rgba(10,10,12,0.12)'
            } 1px, transparent 1px)`
          : undefined,
        backgroundSize: `${scaledGrid}px ${scaledGrid}px`,
        backgroundPosition: `${gridOffsetX}px ${gridOffsetY}px`,
      }}
    >
      <svg className="h-full w-full overflow-hidden" aria-label="Infinite agenda canvas">
        <defs>
          {(
            [
              'black',
              'grey',
              'light-violet',
              'violet',
              'blue',
              'light-blue',
              'yellow',
              'orange',
              'green',
              'light-green',
              'light-red',
              'red',
              'white',
            ] as const
          ).map((c) => {
            const sw = getColorSwatch(c, theme);
            return (
              <pattern
                key={c}
                id={`hatch-${c}`}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="8" height="8" fill={sw.semi} fillOpacity={0.5} />
                <line x1="0" y1="0" x2="0" y2="8" stroke={sw.solid} strokeOpacity={0.38} strokeWidth="2" />
              </pattern>
            );
          })}
        </defs>

        {/* World-Space Layer */}
        <g transform={worldTransform}>
          {/* Shapes */}
          {orderedShapes.map((shape) => renderShapeSvg(shape))}

          {/* Snap target highlight while binding arrow */}
          {snapTargetId &&
            records[snapTargetId] &&
            records[snapTargetId].typeName === 'shape' && (() => {
              const b = getShapeWorldBounds(records[snapTargetId] as TLShapeRecord, records);
              return (
                <rect
                  x={b.x - 4}
                  y={b.y - 4}
                  width={b.w + 8}
                  height={b.h + 8}
                  rx={6}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={2 / camera.z}
                  strokeDasharray={`${5 / camera.z} ${3 / camera.z}`}
                  pointerEvents="none"
                />
              );
            })()}

          {/* Smart alignment snap guides */}
          {snapGuides.map((g, idx) => (
            <line
              key={idx}
              x1={g.axis === 'x' ? g.value : g.from}
              y1={g.axis === 'y' ? g.value : g.from}
              x2={g.axis === 'x' ? g.value : g.to}
              y2={g.axis === 'y' ? g.value : g.to}
              stroke="var(--accent)"
              strokeWidth={1 / camera.z}
              strokeDasharray={`${4 / camera.z} ${3 / camera.z}`}
              pointerEvents="none"
            />
          ))}

          {/* Eraser trail */}
          {eraserTrail.length > 1 && (
            <path
              d={eraserTrail
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                .join(' ')}
              fill="none"
              stroke="var(--text-2)"
              strokeOpacity={0.4}
              strokeWidth={10 / camera.z}
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {/* Marquee Selection Box */}
          {marquee && (marquee.w > 2 || marquee.h > 2) && (
            <rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.w}
              height={marquee.h}
              fill="var(--accent-soft)"
              stroke="var(--accent)"
              strokeWidth={1.25 / camera.z}
              pointerEvents="none"
            />
          )}

          {/* Selection Box & Handles */}
          {selectionUnion && !editingId && (
            <g>
              {selectedArrowData ? (
                <>
                  <circle
                    cx={selectedArrowData.resolved.start.x}
                    cy={selectedArrowData.resolved.start.y}
                    r={5.5 / camera.z}
                    fill={selectedArrowData.bindings.start ? 'var(--accent)' : 'var(--window)'}
                    stroke="var(--accent)"
                    strokeWidth={1.8 / camera.z}
                    className="cursor-move"
                    onPointerDown={(e) =>
                      startArrowHandleDrag(e, selectedArrowData.arrow.id, 'start')
                    }
                  />
                  <circle
                    cx={selectedArrowData.resolved.end.x}
                    cy={selectedArrowData.resolved.end.y}
                    r={5.5 / camera.z}
                    fill={selectedArrowData.bindings.end ? 'var(--accent)' : 'var(--window)'}
                    stroke="var(--accent)"
                    strokeWidth={1.8 / camera.z}
                    className="cursor-move"
                    onPointerDown={(e) =>
                      startArrowHandleDrag(e, selectedArrowData.arrow.id, 'end')
                    }
                  />
                  {selectedArrowData.arrow.props.kind === 'arc' && (
                    <circle
                      cx={selectedArrowData.resolved.mid.x}
                      cy={selectedArrowData.resolved.mid.y}
                      r={(5.5 / camera.z) * 0.85}
                      fill="var(--window)"
                      stroke="var(--accent)"
                      strokeWidth={1.5 / camera.z}
                      className="cursor-grab"
                      onPointerDown={(e) =>
                        startArrowBendDrag(e, selectedArrowData.arrow.id)
                      }
                    />
                  )}
                </>
              ) : selectedLineData ? (
                <>
                  {selectedLineData.pts.map((pt, idx) => {
                    const wx = selectedLineData.origin.x + pt.x;
                    const wy = selectedLineData.origin.y + pt.y;
                    const nextPt = selectedLineData.pts[idx + 1];
                    const r = 5 / camera.z;
                    return (
                      <g key={pt.id}>
                        <circle
                          cx={wx}
                          cy={wy}
                          r={r}
                          fill="var(--window)"
                          stroke="var(--accent)"
                          strokeWidth={1.8 / camera.z}
                          className="cursor-move"
                          onPointerDown={(e) =>
                            startLinePointDrag(e, selectedLineData.line.id, pt.id)
                          }
                        />
                        {nextPt && (
                          <circle
                            cx={(wx + selectedLineData.origin.x + nextPt.x) / 2}
                            cy={(wy + selectedLineData.origin.y + nextPt.y) / 2}
                            r={r * 0.7}
                            fill="var(--accent-soft)"
                            stroke="var(--accent)"
                            strokeWidth={1.2 / camera.z}
                            className="cursor-pointer"
                            onPointerDown={(e) =>
                              addLineMidpointAndDrag(
                                e,
                                selectedLineData.line,
                                pt.index,
                                nextPt.index,
                                {
                                  x: (wx + selectedLineData.origin.x + nextPt.x) / 2,
                                  y: (wy + selectedLineData.origin.y + nextPt.y) / 2,
                                }
                              )
                            }
                          />
                        )}
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
                  <rect
                    x={selectionUnion.x}
                    y={selectionUnion.y}
                    width={selectionUnion.w}
                    height={selectionUnion.h}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={1.5 / camera.z}
                    strokeDasharray={
                      singleSelected?.isLocked
                        ? `${4 / camera.z} ${3 / camera.z}`
                        : undefined
                    }
                    pointerEvents="none"
                  />

                  {singleSelected && resizeHandleList.length > 0 && (
                    <>
                      <line
                        x1={selectionUnion.x + selectionUnion.w / 2}
                        y1={selectionUnion.y}
                        x2={selectionUnion.x + selectionUnion.w / 2}
                        y2={selectionUnion.y - 22 / camera.z}
                        stroke="var(--accent)"
                        strokeWidth={1.2 / camera.z}
                        pointerEvents="none"
                      />
                      <circle
                        cx={selectionUnion.x + selectionUnion.w / 2}
                        cy={selectionUnion.y - 22 / camera.z}
                        r={4.5 / camera.z}
                        fill="var(--window)"
                        stroke="var(--accent)"
                        strokeWidth={1.6 / camera.z}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) =>
                          startRotateDrag(e, singleSelected, selectionUnion)
                        }
                      />
                      {resizeHandleList.map((h) => {
                        const hs = 8 / camera.z;
                        return (
                          <rect
                            key={h.id}
                            x={h.x - hs / 2}
                            y={h.y - hs / 2}
                            width={hs}
                            height={hs}
                            rx={2 / camera.z}
                            fill="var(--window)"
                            stroke="var(--accent)"
                            strokeWidth={1.5 / camera.z}
                            style={{ cursor: h.cursor }}
                            onPointerDown={(e) =>
                              startResizeDrag(
                                e,
                                singleSelected.id,
                                h.id,
                                selectionUnion
                              )
                            }
                          />
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </g>
          )}
        </g>
      </svg>

      {/* Inline text editor overlay */}
      {inlineEditorOverlay}
    </div>
  );
}
