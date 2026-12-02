/**
 * Pure geometry, coordinate transform, path generation, arrow binding resolution,
 * hit testing, and snapping helpers for the tldraw-compatible canvas.
 */

import {
  FONT_SIZE_BY_SIZE,
  STROKE_WIDTH_BY_SIZE,
  type TLArrowShape,
  type TLBindingRecord,
  type TLDrawPoint,
  type TLDrawSegment,
  type TLDrawShape,
  type TLGeoShape,
  type TLGeoVariant,
  type TLLinePoint,
  type TLLineShape,
  type TLNoteShape,
  type TLRecord,
  type TLShapeRecord,
  type TLTextShape,
  type TLVec,
} from '@/lib/canvas/tldraw-types';
import { compareFractionalIndex, readShapeText } from '@/lib/canvas/records-adapter';

export interface CameraState {
  x: number;
  y: number;
  z: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ResolvedArrow {
  /** World-space start point */
  start: TLVec;
  /** World-space end point */
  end: TLVec;
  /** World-space control/midpoint along path */
  mid: TLVec;
  /** Start tangent angle (radians, pointing outward from start toward path) */
  startAngle: number;
  /** End tangent angle (radians, pointing into end from path) */
  endAngle: number;
  /** World-space SVG path d string */
  path: string;
  /** Local-space (relative to arrow origin) start point */
  localStart: TLVec;
  /** Local-space (relative to arrow origin) end point */
  localEnd: TLVec;
  /** Local-space control/midpoint */
  localMid: TLVec;
  /** Local-space SVG path d string */
  localPath: string;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  value: number;
  from: number;
  to: number;
}

export const NOTE_WIDTH = 200;
export const NOTE_MIN_HEIGHT = 200;
export const MIN_CAMERA_ZOOM = 0.1;
export const MAX_CAMERA_ZOOM = 8;

export function screenToWorld(pt: TLVec, camera: CameraState): TLVec {
  return {
    x: pt.x / camera.z - camera.x,
    y: pt.y / camera.z - camera.y,
  };
}

export function worldToScreen(pt: TLVec, camera: CameraState): TLVec {
  return {
    x: (pt.x + camera.x) * camera.z,
    y: (pt.y + camera.y) * camera.z,
  };
}

export function clampZoom(z: number): number {
  return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, z));
}

export function rotatePoint(pt: TLVec, origin: TLVec, rad: number): TLVec {
  if (!rad) return pt;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - origin.x;
  const dy = pt.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

/**
 * Check whether a shape belongs to a given page (directly or nested inside frames/groups).
 */
export function isShapeOnPage(
  shape: TLShapeRecord,
  pageId: string,
  records: Record<string, TLRecord>
): boolean {
  let parentId = shape.parentId;
  let guard = 0;
  while (parentId && guard < 32) {
    if (parentId === pageId) return true;
    const parent = records[parentId];
    if (!parent || parent.typeName !== 'shape') return false;
    parentId = (parent as TLShapeRecord).parentId;
    guard += 1;
  }
  return false;
}

/**
 * Walk parentId chain (frames & groups) to get the world-space origin and accumulated rotation.
 */
export function getShapeWorldTransform(
  shape: TLShapeRecord,
  records: Record<string, TLRecord>
): { x: number; y: number; rotation: number } {
  const chain: TLShapeRecord[] = [shape];
  let current: TLShapeRecord = shape;
  let guard = 0;

  while (guard < 32) {
    const parent = records[current.parentId];
    if (!parent || parent.typeName !== 'shape') break;
    current = parent as TLShapeRecord;
    chain.push(current);
    guard += 1;
  }

  let wx = 0;
  let wy = 0;
  let rot = 0;

  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const node = chain[i];
    if (rot === 0) {
      wx += node.x;
      wy += node.y;
    } else {
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      wx += node.x * cos - node.y * sin;
      wy += node.x * sin + node.y * cos;
    }
    rot += node.rotation || 0;
  }

  return { x: wx, y: wy, rotation: rot };
}

export function getShapeWorldOrigin(
  shape: TLShapeRecord,
  records: Record<string, TLRecord>
): TLVec {
  const t = getShapeWorldTransform(shape, records);
  return { x: t.x, y: t.y };
}

export function getDirectChildren(
  parentId: string,
  records: Record<string, TLRecord>
): TLShapeRecord[] {
  return Object.values(records)
    .filter(
      (r): r is TLShapeRecord =>
        r.typeName === 'shape' && (r as TLShapeRecord).parentId === parentId
    )
    .sort((a, b) => compareFractionalIndex(a.index, b.index));
}

export function getDescendantShapeIds(
  rootIds: readonly string[],
  records: Record<string, TLRecord>
): string[] {
  const seen = new Set<string>();
  const queue = [...rootIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const r of Object.values(records)) {
      if (r.typeName === 'shape' && (r as TLShapeRecord).parentId === id) {
        queue.push(r.id);
      }
    }
  }
  return Array.from(seen);
}

/**
 * Estimate text shape dimensions deterministically (no DOM required, pure for unit tests).
 */
export function estimateTextBounds(shape: TLTextShape): { w: number; h: number } {
  const text = readShapeText(shape.props as Record<string, unknown>);
  const scale = shape.props.scale || 1;
  const unscaledFontSize = FONT_SIZE_BY_SIZE[shape.props.size] ?? 24;
  const lineHeight = unscaledFontSize * 1.35;
  const charWidth = unscaledFontSize * 0.56;

  if (shape.props.autoSize) {
    const lines = (text || ' ').split('\n');
    const maxLen = Math.max(1, ...lines.map((l) => l.length));
    const estW = Math.max(16, Math.ceil(maxLen * charWidth + 8));
    // In tldraw, props.w is the unscaled measured width; keep it when provided
    const unscaledW = shape.props.w && shape.props.w > 0 ? shape.props.w : estW;
    const unscaledH = Math.max(lineHeight, Math.ceil(lines.length * lineHeight));
    return { w: unscaledW * scale, h: unscaledH * scale };
  }

  const fixedUnscaledW = Math.max(40, shape.props.w || 180);
  const charsPerLine = Math.max(1, Math.floor((fixedUnscaledW - 8) / charWidth));
  const rawLines = (text || ' ').split('\n');
  let totalLines = 0;
  for (const line of rawLines) {
    totalLines += Math.max(1, Math.ceil(Math.max(1, line.length) / charsPerLine));
  }
  const unscaledH = Math.max(lineHeight, Math.ceil(totalLines * lineHeight));
  return { w: fixedUnscaledW * scale, h: unscaledH * scale };
}

export function getSortedLinePoints(pointsMap: Record<string, TLLinePoint>): TLLinePoint[] {
  return Object.values(pointsMap).sort((a, b) =>
    compareFractionalIndex(a.index, b.index)
  );
}

export function extractDrawPoints(segments: TLDrawSegment[]): TLDrawPoint[][] {
  const result: TLDrawPoint[][] = [];
  for (const seg of segments) {
    if (Array.isArray(seg.points)) {
      result.push(seg.points);
    }
  }
  return result;
}

/**
 * Local bounding box (relative to the shape's own `(shape.x, shape.y)` origin).
 */
export function getShapeLocalBounds(
  shape: TLShapeRecord,
  records: Record<string, TLRecord>
): Rect {
  switch (shape.type) {
    case 'geo': {
      const s = shape as TLGeoShape;
      return {
        x: 0,
        y: 0,
        w: Math.max(1, s.props.w || 1),
        h: Math.max(1, (s.props.h || 1) + (s.props.growY || 0)),
      };
    }
    case 'frame': {
      const p = shape.props as { w?: number; h?: number };
      return {
        x: 0,
        y: 0,
        w: Math.max(1, p.w || 320),
        h: Math.max(1, p.h || 240),
      };
    }
    case 'image': {
      const p = shape.props as { w?: number; h?: number };
      return {
        x: 0,
        y: 0,
        w: Math.max(1, p.w || 240),
        h: Math.max(1, p.h || 180),
      };
    }
    case 'note': {
      const s = shape as TLNoteShape;
      const scale = s.props.scale || 1;
      return {
        x: 0,
        y: 0,
        w: NOTE_WIDTH * scale,
        h: (NOTE_MIN_HEIGHT + (s.props.growY || 0)) * scale,
      };
    }
    case 'text': {
      const { w, h } = estimateTextBounds(shape as TLTextShape);
      return { x: 0, y: 0, w, h };
    }
    case 'line': {
      const pts = getSortedLinePoints((shape as TLLineShape).props.points);
      if (pts.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pt of pts) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      return {
        x: minX,
        y: minY,
        w: Math.max(4, maxX - minX),
        h: Math.max(4, maxY - minY),
      };
    }
    case 'draw': {
      const s = shape as TLDrawShape;
      const groups = extractDrawPoints(s.props.segments || []);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pts of groups) {
        for (const pt of pts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
      }
      if (!Number.isFinite(minX)) {
        return { x: 0, y: 0, w: 32, h: 32 };
      }
      const sx = s.props.scaleX ?? 1;
      const sy = s.props.scaleY ?? 1;
      return {
        x: minX * sx,
        y: minY * sy,
        w: Math.max(4, (maxX - minX) * sx),
        h: Math.max(4, (maxY - minY) * sy),
      };
    }
    case 'arrow': {
      const resolved = resolveArrowGeometry(shape as TLArrowShape, records);
      const pts = [resolved.localStart, resolved.localEnd, resolved.localMid];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pt of pts) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      return {
        x: minX,
        y: minY,
        w: Math.max(4, maxX - minX),
        h: Math.max(4, maxY - minY),
      };
    }
    case 'group': {
      const children = getDirectChildren(shape.id, records);
      if (children.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const child of children) {
        const cb = getShapeLocalBounds(child, records);
        const corners = [
          { x: cb.x, y: cb.y },
          { x: cb.x + cb.w, y: cb.y },
          { x: cb.x + cb.w, y: cb.y + cb.h },
          { x: cb.x, y: cb.y + cb.h },
        ].map((c) => {
          const r = rotatePoint(c, { x: 0, y: 0 }, child.rotation || 0);
          return { x: r.x + child.x, y: r.y + child.y };
        });
        for (const c of corners) {
          if (c.x < minX) minX = c.x;
          if (c.y < minY) minY = c.y;
          if (c.x > maxX) maxX = c.x;
          if (c.y > maxY) maxY = c.y;
        }
      }
      return {
        x: minX,
        y: minY,
        w: Math.max(1, maxX - minX),
        h: Math.max(1, maxY - minY),
      };
    }
    default: {
      const p = shape.props as { w?: number; h?: number };
      return {
        x: 0,
        y: 0,
        w: Math.max(24, Number(p.w) || 120),
        h: Math.max(24, Number(p.h) || 80),
      };
    }
  }
}

/**
 * Axis-aligned world-space bounding box of a shape (accounting for parent chain & rotation).
 */
export function getShapeWorldBounds(
  shape: TLShapeRecord,
  records: Record<string, TLRecord>
): Rect {
  if (shape.type === 'arrow') {
    const resolved = resolveArrowGeometry(shape as TLArrowShape, records);
    const pts = [resolved.start, resolved.end, resolved.mid];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return {
      x: minX,
      y: minY,
      w: Math.max(4, maxX - minX),
      h: Math.max(4, maxY - minY),
    };
  }

  const local = getShapeLocalBounds(shape, records);
  const { x, y, rotation } = getShapeWorldTransform(shape, records);

  if (!rotation) {
    return {
      x: x + local.x,
      y: y + local.y,
      w: local.w,
      h: local.h,
    };
  }

  const corners = [
    { x: local.x, y: local.y },
    { x: local.x + local.w, y: local.y },
    { x: local.x + local.w, y: local.y + local.h },
    { x: local.x, y: local.y + local.h },
  ].map((c) => {
    const rot = rotatePoint(c, { x: 0, y: 0 }, rotation);
    return { x: x + rot.x, y: y + rot.y };
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }

  return {
    x: minX,
    y: minY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
  };
}

export function getUnionBounds(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

export function rectContainsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

/**
 * Intersect ray from `center` toward `target` with axis-aligned box `rect`,
 * padding outward by `pad` pixels so arrowheads touch the shape's outer edge cleanly.
 */
function clipPointToRectEdge(rect: Rect, anchor: TLVec, toward: TLVec, pad = 6): TLVec {
  const dx = toward.x - anchor.x;
  const dy = toward.y - anchor.y;
  if (Math.hypot(dx, dy) < 1e-3) return anchor;

  const left = rect.x - pad;
  const right = rect.x + rect.w + pad;
  const top = rect.y - pad;
  const bottom = rect.y + rect.h + pad;

  const candidates: number[] = [];
  if (dx > 0) candidates.push((right - anchor.x) / dx);
  if (dx < 0) candidates.push((left - anchor.x) / dx);
  if (dy > 0) candidates.push((bottom - anchor.y) / dy);
  if (dy < 0) candidates.push((top - anchor.y) / dy);

  const positive = candidates.filter((t) => t > 0 && Number.isFinite(t));
  if (positive.length === 0) return anchor;
  const t = Math.min(...positive);
  if (t >= 1) return anchor;

  return {
    x: anchor.x + dx * t,
    y: anchor.y + dy * t,
  };
}

/**
 * Find arrow binding records (`fromId === arrow.id`) for `start` and `end`.
 */
export function getArrowBindings(
  arrowId: string,
  records: Record<string, TLRecord>
): { start: TLBindingRecord | null; end: TLBindingRecord | null } {
  let start: TLBindingRecord | null = null;
  let end: TLBindingRecord | null = null;
  for (const r of Object.values(records)) {
    if (r.typeName === 'binding' && (r as TLBindingRecord).fromId === arrowId) {
      const b = r as TLBindingRecord;
      if (b.props?.terminal === 'start') start = b;
      if (b.props?.terminal === 'end') end = b;
    }
  }
  return { start, end };
}

/**
 * Resolve world-space and local-space arrow endpoints, bend/elbow path, midpoint, and arrowhead angles.
 * Respects live `binding` records so moving a bound shape dynamically moves the arrow endpoint.
 */
export function resolveArrowGeometry(
  arrow: TLArrowShape,
  records: Record<string, TLRecord>
): ResolvedArrow {
  const origin = getShapeWorldOrigin(arrow, records);
  const { start: startBinding, end: endBinding } = getArrowBindings(arrow.id, records);

  let rawStart: TLVec = {
    x: origin.x + (arrow.props.start?.x ?? 0),
    y: origin.y + (arrow.props.start?.y ?? 0),
  };
  let rawEnd: TLVec = {
    x: origin.x + (arrow.props.end?.x ?? 0),
    y: origin.y + (arrow.props.end?.y ?? 0),
  };

  let startTargetBounds: Rect | null = null;
  if (startBinding) {
    const target = records[startBinding.toId];
    if (target && target.typeName === 'shape' && target.id !== arrow.id) {
      startTargetBounds = getShapeWorldBounds(target as TLShapeRecord, records);
      const ax = startBinding.props.normalizedAnchor?.x ?? 0.5;
      const ay = startBinding.props.normalizedAnchor?.y ?? 0.5;
      rawStart = {
        x: startTargetBounds.x + startTargetBounds.w * ax,
        y: startTargetBounds.y + startTargetBounds.h * ay,
      };
    }
  }

  let endTargetBounds: Rect | null = null;
  if (endBinding) {
    const target = records[endBinding.toId];
    if (target && target.typeName === 'shape' && target.id !== arrow.id) {
      endTargetBounds = getShapeWorldBounds(target as TLShapeRecord, records);
      const ax = endBinding.props.normalizedAnchor?.x ?? 0.5;
      const ay = endBinding.props.normalizedAnchor?.y ?? 0.5;
      rawEnd = {
        x: endTargetBounds.x + endTargetBounds.w * ax,
        y: endTargetBounds.y + endTargetBounds.h * ay,
      };
    }
  }

  let start = rawStart;
  let end = rawEnd;

  if (startBinding && startTargetBounds && !startBinding.props.isExact) {
    start = clipPointToRectEdge(startTargetBounds, rawStart, rawEnd, 6);
  }
  if (endBinding && endTargetBounds && !endBinding.props.isExact) {
    end = clipPointToRectEdge(endTargetBounds, rawEnd, rawStart, 6);
  }

  const localStart = { x: start.x - origin.x, y: start.y - origin.y };
  const localEnd = { x: end.x - origin.x, y: end.y - origin.y };

  if (arrow.props.kind === 'elbow') {
    const midRatio = Math.max(0.05, Math.min(0.95, arrow.props.elbowMidPoint ?? 0.5));
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const horizontalFirst = Math.abs(dx) >= Math.abs(dy);

    let pts: TLVec[];
    if (horizontalFirst) {
      const mx = start.x + dx * midRatio;
      pts = [start, { x: mx, y: start.y }, { x: mx, y: end.y }, end];
    } else {
      const my = start.y + dy * midRatio;
      pts = [start, { x: start.x, y: my }, { x: end.x, y: my }, end];
    }

    const mid = {
      x: (pts[1].x + pts[2].x) / 2,
      y: (pts[1].y + pts[2].y) / 2,
    };
    const localMid = { x: mid.x - origin.x, y: mid.y - origin.y };
    const path = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');
    const localPath = pts
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${(p.x - origin.x).toFixed(2)} ${(p.y - origin.y).toFixed(2)}`
      )
      .join(' ');

    const startAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
    const endAngle = Math.atan2(pts[3].y - pts[2].y, pts[3].x - pts[2].x);

    return {
      start,
      end,
      mid,
      startAngle,
      endAngle,
      path,
      localStart,
      localEnd,
      localMid,
      localPath,
    };
  }

  // Arc (straight or quadratic Bezier bent by `props.bend`)
  const bend = arrow.props.bend || 0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Unit perpendicular vector
  const nx = -dy / dist;
  const ny = dx / dist;

  const chordMid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  // For a quadratic Bezier B(0.5) = 0.25*P0 + 0.5*C + 0.25*P1, placing C at 2*bend puts the curve apex at `bend`
  const ctrl = {
    x: chordMid.x + nx * bend * 2,
    y: chordMid.y + ny * bend * 2,
  };
  const mid = {
    x: chordMid.x + nx * bend,
    y: chordMid.y + ny * bend,
  };
  const localCtrl = { x: ctrl.x - origin.x, y: ctrl.y - origin.y };
  const localMid = { x: mid.x - origin.x, y: mid.y - origin.y };

  let path: string;
  let localPath: string;
  let startAngle: number;
  let endAngle: number;

  if (Math.abs(bend) < 0.5) {
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} L ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    localPath = `M ${localStart.x.toFixed(2)} ${localStart.y.toFixed(2)} L ${localEnd.x.toFixed(2)} ${localEnd.y.toFixed(2)}`;
    startAngle = Math.atan2(dy, dx);
    endAngle = startAngle;
  } else {
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} Q ${ctrl.x.toFixed(2)} ${ctrl.y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    localPath = `M ${localStart.x.toFixed(2)} ${localStart.y.toFixed(2)} Q ${localCtrl.x.toFixed(2)} ${localCtrl.y.toFixed(2)} ${localEnd.x.toFixed(2)} ${localEnd.y.toFixed(2)}`;
    startAngle = Math.atan2(ctrl.y - start.y, ctrl.x - start.x);
    endAngle = Math.atan2(end.y - ctrl.y, end.x - ctrl.x);
  }

  return {
    start,
    end,
    mid,
    startAngle,
    endAngle,
    path,
    localStart,
    localEnd,
    localMid,
    localPath,
  };
}

/**
 * Build SVG path string for a `line` shape (`spline: 'line' | 'cubic'`).
 */
export function buildLinePath(
  pointsMap: Record<string, TLLinePoint>,
  spline: 'line' | 'cubic'
): string {
  const pts = getSortedLinePoints(pointsMap);
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${(pts[0].x + 0.1).toFixed(2)} ${pts[0].y.toFixed(2)}`;
  }

  if (spline === 'line' || pts.length === 2) {
    return pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');
  }

  // Smooth Catmull-Rom to cubic Bezier conversion
  const parts: string[] = [`M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    parts.push(
      `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
    );
  }
  return parts.join(' ');
}

/**
 * Build SVG path string for a freehand `draw` shape.
 */
export function buildDrawPath(segments: TLDrawSegment[], isClosed = false): string {
  const parts: string[] = [];
  for (const seg of segments) {
    if (!Array.isArray(seg.points) || seg.points.length === 0) continue;
    const pts = seg.points;
    if (pts.length === 1) {
      parts.push(
        `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${(pts[0].x + 0.5).toFixed(2)} ${(pts[0].y + 0.5).toFixed(2)}`
      );
      continue;
    }
    if (seg.type === 'straight' || pts.length === 2) {
      parts.push(
        pts
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
          .join(' ')
      );
      continue;
    }

    // Smooth quadratic midpoint path
    const segParts: string[] = [`M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`];
    for (let i = 1; i < pts.length - 1; i += 1) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      segParts.push(
        `Q ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`
      );
    }
    const last = pts[pts.length - 1];
    segParts.push(`L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`);
    parts.push(segParts.join(' '));
  }

  if (isClosed && parts.length > 0) {
    parts.push('Z');
  }
  return parts.join(' ');
}

/**
 * Generate SVG path string for all 20 tldraw `geo` shape variants in `[0, w] x [0, h]`.
 */
export function getGeoPath(geo: TLGeoVariant, w: number, h: number): string {
  const W = Math.max(1, w);
  const H = Math.max(1, h);
  const r = Math.min(2, W / 8, H / 8);

  const regularPolygon = (sides: number, offsetAngle = -Math.PI / 2): string => {
    const cx = W / 2;
    const cy = H / 2;
    const rx = W / 2;
    const ry = H / 2;
    const pts: string[] = [];
    for (let i = 0; i < sides; i += 1) {
      const a = offsetAngle + (i * 2 * Math.PI) / sides;
      pts.push(
        `${i === 0 ? 'M' : 'L'} ${(cx + rx * Math.cos(a)).toFixed(2)} ${(cy + ry * Math.sin(a)).toFixed(2)}`
      );
    }
    return `${pts.join(' ')} Z`;
  };

  switch (geo) {
    case 'rectangle':
    case 'x-box':
    case 'check-box':
      return `M ${r} 0 H ${W - r} Q ${W} 0 ${W} ${r} V ${H - r} Q ${W} ${H} ${W - r} ${H} H ${r} Q 0 ${H} 0 ${H - r} V ${r} Q 0 0 ${r} 0 Z`;

    case 'ellipse': {
      const rx = W / 2;
      const ry = H / 2;
      return `M ${rx} 0 A ${rx} ${ry} 0 1 0 ${rx} ${H} A ${rx} ${ry} 0 1 0 ${rx} 0 Z`;
    }

    case 'oval': {
      const rad = Math.min(W, H) / 2;
      return `M ${rad} 0 H ${W - rad} A ${rad} ${rad} 0 0 1 ${W - rad} ${H} H ${rad} A ${rad} ${rad} 0 0 1 ${rad} 0 Z`;
    }

    case 'triangle':
      return `M ${(W / 2).toFixed(2)} 0 L ${W.toFixed(2)} ${H.toFixed(2)} L 0 ${H.toFixed(2)} Z`;

    case 'diamond':
      return `M ${(W / 2).toFixed(2)} 0 L ${W.toFixed(2)} ${(H / 2).toFixed(2)} L ${(W / 2).toFixed(2)} ${H.toFixed(2)} L 0 ${(H / 2).toFixed(2)} Z`;

    case 'pentagon':
      return regularPolygon(5);

    case 'hexagon':
      return regularPolygon(6);

    case 'octagon':
      return regularPolygon(8, -Math.PI / 2 + Math.PI / 8);

    case 'star': {
      const cx = W / 2;
      const cy = H / 2;
      const rx = W / 2;
      const ry = H / 2;
      const pts: string[] = [];
      for (let i = 0; i < 10; i += 1) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const mult = i % 2 === 0 ? 1 : 0.42;
        pts.push(
          `${i === 0 ? 'M' : 'L'} ${(cx + rx * mult * Math.cos(a)).toFixed(2)} ${(cy + ry * mult * Math.sin(a)).toFixed(2)}`
        );
      }
      return `${pts.join(' ')} Z`;
    }

    case 'rhombus': {
      const off = W * 0.2;
      return `M ${off.toFixed(2)} 0 L ${W.toFixed(2)} 0 L ${(W - off).toFixed(2)} ${H.toFixed(2)} L 0 ${H.toFixed(2)} Z`;
    }

    case 'rhombus-2': {
      const off = W * 0.2;
      return `M 0 0 L ${(W - off).toFixed(2)} 0 L ${W.toFixed(2)} ${H.toFixed(2)} L ${off.toFixed(2)} ${H.toFixed(2)} Z`;
    }

    case 'trapezoid': {
      const off = W * 0.18;
      return `M ${off.toFixed(2)} 0 L ${(W - off).toFixed(2)} 0 L ${W.toFixed(2)} ${H.toFixed(2)} L 0 ${H.toFixed(2)} Z`;
    }

    case 'cloud':
      return [
        `M ${(W * 0.22).toFixed(2)} ${(H * 0.78).toFixed(2)}`,
        `C ${(W * 0.05).toFixed(2)} ${(H * 0.78).toFixed(2)} 0 ${(H * 0.56).toFixed(2)} ${(W * 0.14).toFixed(2)} ${(H * 0.45).toFixed(2)}`,
        `C ${(W * 0.12).toFixed(2)} ${(H * 0.24).toFixed(2)} ${(W * 0.34).toFixed(2)} ${(H * 0.12).toFixed(2)} ${(W * 0.48).toFixed(2)} ${(H * 0.24).toFixed(2)}`,
        `C ${(W * 0.58).toFixed(2)} ${(H * 0.06).toFixed(2)} ${(W * 0.86).toFixed(2)} ${(H * 0.16).toFixed(2)} ${(W * 0.85).toFixed(2)} ${(H * 0.40).toFixed(2)}`,
        `C ${(W * 1.02).toFixed(2)} ${(H * 0.46).toFixed(2)} ${(W * 0.98).toFixed(2)} ${(H * 0.78).toFixed(2)} ${(W * 0.78).toFixed(2)} ${(H * 0.78).toFixed(2)}`,
        'Z',
      ].join(' ');

    case 'heart':
      return [
        `M ${(W * 0.5).toFixed(2)} ${(H * 0.94).toFixed(2)}`,
        `C ${(W * 0.12).toFixed(2)} ${(H * 0.68).toFixed(2)} 0 ${(H * 0.42).toFixed(2)} ${(W * 0.02).toFixed(2)} ${(H * 0.28).toFixed(2)}`,
        `C ${(W * 0.05).toFixed(2)} ${(H * 0.04).toFixed(2)} ${(W * 0.36).toFixed(2)} ${(H * 0.02).toFixed(2)} ${(W * 0.5).toFixed(2)} ${(H * 0.24).toFixed(2)}`,
        `C ${(W * 0.64).toFixed(2)} ${(H * 0.02).toFixed(2)} ${(W * 0.95).toFixed(2)} ${(H * 0.04).toFixed(2)} ${(W * 0.98).toFixed(2)} ${(H * 0.28).toFixed(2)}`,
        `C ${W.toFixed(2)} ${(H * 0.42).toFixed(2)} ${(W * 0.88).toFixed(2)} ${(H * 0.68).toFixed(2)} ${(W * 0.5).toFixed(2)} ${(H * 0.94).toFixed(2)}`,
        'Z',
      ].join(' ');

    case 'arrow-right':
      return `M 0 ${(H * 0.28).toFixed(2)} H ${(W * 0.56).toFixed(2)} V 0 L ${W.toFixed(2)} ${(H * 0.5).toFixed(2)} L ${(W * 0.56).toFixed(2)} ${H.toFixed(2)} V ${(H * 0.72).toFixed(2)} H 0 Z`;

    case 'arrow-left':
      return `M ${W.toFixed(2)} ${(H * 0.28).toFixed(2)} H ${(W * 0.44).toFixed(2)} V 0 L 0 ${(H * 0.5).toFixed(2)} L ${(W * 0.44).toFixed(2)} ${H.toFixed(2)} V ${(H * 0.72).toFixed(2)} H ${W.toFixed(2)} Z`;

    case 'arrow-up':
      return `M ${(W * 0.28).toFixed(2)} ${H.toFixed(2)} V ${(H * 0.44).toFixed(2)} H 0 L ${(W * 0.5).toFixed(2)} 0 L ${W.toFixed(2)} ${(H * 0.44).toFixed(2)} H ${(W * 0.72).toFixed(2)} V ${H.toFixed(2)} Z`;

    case 'arrow-down':
      return `M ${(W * 0.28).toFixed(2)} 0 V ${(H * 0.56).toFixed(2)} H 0 L ${(W * 0.5).toFixed(2)} ${H.toFixed(2)} L ${W.toFixed(2)} ${(H * 0.56).toFixed(2)} H ${(W * 0.72).toFixed(2)} V 0 Z`;

    default:
      return `M 0 0 H ${W} V ${H} H 0 Z`;
  }
}

function pointToSegmentDist(p: TLVec, a: TLVec, b: TLVec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestShape(
  worldPt: TLVec,
  shape: TLShapeRecord,
  records: Record<string, TLRecord>,
  tolerance: number
): boolean {
  if (shape.type === 'group') return false; // hit children directly and resolve top-most selectable group

  if (shape.type === 'arrow') {
    const resolved = resolveArrowGeometry(shape as TLArrowShape, records);
    const strokeW = STROKE_WIDTH_BY_SIZE[(shape as TLArrowShape).props.size] ?? 3.5;
    const hitR = Math.max(tolerance, strokeW + 6);
    const d1 = pointToSegmentDist(worldPt, resolved.start, resolved.mid);
    const d2 = pointToSegmentDist(worldPt, resolved.mid, resolved.end);
    return Math.min(d1, d2) <= hitR;
  }

  const { x, y, rotation } = getShapeWorldTransform(shape, records);
  const localPt = rotatePoint(
    { x: worldPt.x - x, y: worldPt.y - y },
    { x: 0, y: 0 },
    -(rotation || 0)
  );

  if (shape.type === 'line') {
    const pts = getSortedLinePoints((shape as TLLineShape).props.points);
    const strokeW = STROKE_WIDTH_BY_SIZE[(shape as TLLineShape).props.size] ?? 3.5;
    const hitR = Math.max(tolerance, strokeW + 6);
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (pointToSegmentDist(localPt, pts[i], pts[i + 1]) <= hitR) return true;
    }
    return false;
  }

  if (shape.type === 'draw') {
    const s = shape as TLDrawShape;
    const strokeW = STROKE_WIDTH_BY_SIZE[s.props.size] ?? 3.5;
    const hitR = Math.max(tolerance, strokeW + 6);
    const groups = extractDrawPoints(s.props.segments || []);
    const sx = s.props.scaleX ?? 1;
    const sy = s.props.scaleY ?? 1;
    for (const pts of groups) {
      if (pts.length === 1) {
        if (Math.hypot(localPt.x - pts[0].x * sx, localPt.y - pts[0].y * sy) <= hitR) {
          return true;
        }
      }
      for (let i = 0; i < pts.length - 1; i += 1) {
        if (
          pointToSegmentDist(
            localPt,
            { x: pts[i].x * sx, y: pts[i].y * sy },
            { x: pts[i + 1].x * sx, y: pts[i + 1].y * sy }
          ) <= hitR
        ) {
          return true;
        }
      }
    }
    return false;
  }

  const bounds = getShapeLocalBounds(shape, records);

  if (shape.type === 'frame') {
    // Allow hitting frame label tab above frame OR frame border OR inside frame
    const inHeader =
      localPt.x >= -2 &&
      localPt.x <= Math.min(bounds.w, 220) &&
      localPt.y >= -28 &&
      localPt.y <= 0;
    if (inHeader) return true;
    const nearBorder =
      localPt.x >= -tolerance &&
      localPt.x <= bounds.w + tolerance &&
      localPt.y >= -tolerance &&
      localPt.y <= bounds.h + tolerance &&
      (Math.abs(localPt.x) <= tolerance ||
        Math.abs(localPt.x - bounds.w) <= tolerance ||
        Math.abs(localPt.y) <= tolerance ||
        Math.abs(localPt.y - bounds.h) <= tolerance);
    return nearBorder;
  }

  const pad = Math.min(tolerance, 8);
  return (
    localPt.x >= bounds.x - pad &&
    localPt.x <= bounds.x + bounds.w + pad &&
    localPt.y >= bounds.y - pad &&
    localPt.y <= bounds.y + bounds.h + pad
  );
}

/**
 * Resolve top-most selectable ancestor (if shape is inside a `group`, select the outermost `group` on the page).
 */
export function getOutermostGroupId(
  shapeId: string,
  records: Record<string, TLRecord>
): string {
  let currentId = shapeId;
  let resultId = shapeId;
  let guard = 0;
  while (guard < 16) {
    const rec = records[currentId];
    if (!rec || rec.typeName !== 'shape') break;
    const parent = records[(rec as TLShapeRecord).parentId];
    if (!parent || parent.typeName !== 'shape') break;
    if ((parent as TLShapeRecord).type === 'group') {
      resultId = parent.id;
    }
    currentId = parent.id;
    guard += 1;
  }
  return resultId;
}

/**
 * Get all shapes on `activePageId` sorted bottom-to-top in rendering order.
 */
export function getPageShapesInOrder(
  records: Record<string, TLRecord>,
  activePageId: string
): TLShapeRecord[] {
  const ordered: TLShapeRecord[] = [];

  const visit = (parentId: string) => {
    const children = getDirectChildren(parentId, records);
    for (const child of children) {
      ordered.push(child);
      if (child.type === 'frame' || child.type === 'group') {
        visit(child.id);
      }
    }
  };

  visit(activePageId);
  return ordered;
}

/**
 * Top-most hit test at a world point.
 */
export function hitTestPoint(
  worldPt: TLVec,
  records: Record<string, TLRecord>,
  activePageId: string,
  zoom: number,
  options?: { excludeIds?: Set<string>; includeGroups?: boolean }
): TLShapeRecord | null {
  const ordered = getPageShapesInOrder(records, activePageId);
  const tolerance = 8 / Math.max(0.25, zoom);

  // Iterate top-to-bottom; prefer non-frame shapes over frames when overlapping
  let frameHit: TLShapeRecord | null = null;
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const shape = ordered[i];
    if (options?.excludeIds?.has(shape.id)) continue;
    if (hitTestShape(worldPt, shape, records, tolerance)) {
      if (shape.type === 'frame') {
        if (!frameHit) frameHit = shape;
        continue;
      }
      if (options?.includeGroups !== false) {
        const groupId = getOutermostGroupId(shape.id, records);
        const groupRec = records[groupId];
        if (groupRec && groupRec.typeName === 'shape') {
          return groupRec as TLShapeRecord;
        }
      }
      return shape;
    }
  }
  return frameHit;
}

/**
 * Find a bindable target shape under `worldPt` (for live arrow snapping).
 */
export function findBindableTarget(
  worldPt: TLVec,
  records: Record<string, TLRecord>,
  activePageId: string,
  excludeArrowId?: string
): { shape: TLShapeRecord; normalizedAnchor: TLVec } | null {
  const ordered = getPageShapesInOrder(records, activePageId);
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const shape = ordered[i];
    if (shape.id === excludeArrowId) continue;
    if (
      shape.type === 'arrow' ||
      shape.type === 'line' ||
      shape.type === 'draw' ||
      shape.type === 'group'
    ) {
      continue;
    }
    const bounds = getShapeWorldBounds(shape, records);
    const pad = 10;
    if (
      worldPt.x >= bounds.x - pad &&
      worldPt.x <= bounds.x + bounds.w + pad &&
      worldPt.y >= bounds.y - pad &&
      worldPt.y <= bounds.y + bounds.h + pad
    ) {
      const nx = Math.max(0.05, Math.min(0.95, (worldPt.x - bounds.x) / Math.max(1, bounds.w)));
      const ny = Math.max(0.05, Math.min(0.95, (worldPt.y - bounds.y) / Math.max(1, bounds.h)));
      // Snap near center if close to 0.5
      const snappedX = Math.abs(nx - 0.5) < 0.15 ? 0.5 : Number(nx.toFixed(3));
      const snappedY = Math.abs(ny - 0.5) < 0.15 ? 0.5 : Number(ny.toFixed(3));
      return { shape, normalizedAnchor: { x: snappedX, y: snappedY } };
    }
  }
  return null;
}

/**
 * Find all selectable shapes intersecting a marquee world-space rectangle.
 */
export function getShapesInMarquee(
  marquee: Rect,
  records: Record<string, TLRecord>,
  activePageId: string
): string[] {
  const ordered = getPageShapesInOrder(records, activePageId);
  const selected = new Set<string>();
  for (const shape of ordered) {
    if (shape.type === 'group') continue;
    const bounds = getShapeWorldBounds(shape, records);
    if (rectsIntersect(marquee, bounds)) {
      selected.add(getOutermostGroupId(shape.id, records));
    }
  }
  return Array.from(selected);
}

/**
 * Snap a point to grid or nearby shape edges/centers.
 */
export function snapDeltaToShapesOrGrid(
  movingBounds: Rect,
  otherBounds: readonly Rect[],
  gridSize: number,
  snapEnabled: boolean,
  zoom: number
): { dx: number; dy: number; guides: SnapGuide[] } {
  if (!snapEnabled) return { dx: 0, dy: 0, guides: [] };

  const threshold = 6 / Math.max(0.25, zoom);
  let bestDx: number | null = null;
  let bestDy: number | null = null;
  let guideX: SnapGuide | null = null;
  let guideY: SnapGuide | null = null;

  const movingXs = [
    movingBounds.x,
    movingBounds.x + movingBounds.w / 2,
    movingBounds.x + movingBounds.w,
  ];
  const movingYs = [
    movingBounds.y,
    movingBounds.y + movingBounds.h / 2,
    movingBounds.y + movingBounds.h,
  ];

  for (const other of otherBounds) {
    const otherXs = [other.x, other.x + other.w / 2, other.x + other.w];
    const otherYs = [other.y, other.y + other.h / 2, other.y + other.h];

    for (const mx of movingXs) {
      for (const ox of otherXs) {
        const diff = ox - mx;
        if (Math.abs(diff) <= threshold && (bestDx === null || Math.abs(diff) < Math.abs(bestDx))) {
          bestDx = diff;
          guideX = {
            axis: 'x',
            value: ox,
            from: Math.min(movingBounds.y, other.y) - 20,
            to: Math.max(movingBounds.y + movingBounds.h, other.y + other.h) + 20,
          };
        }
      }
    }

    for (const my of movingYs) {
      for (const oy of otherYs) {
        const diff = oy - my;
        if (Math.abs(diff) <= threshold && (bestDy === null || Math.abs(diff) < Math.abs(bestDy))) {
          bestDy = diff;
          guideY = {
            axis: 'y',
            value: oy,
            from: Math.min(movingBounds.x, other.x) - 20,
            to: Math.max(movingBounds.x + movingBounds.w, other.x + other.w) + 20,
          };
        }
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);

  const step = Math.max(2, gridSize || 10);
  const dx =
    bestDx !== null
      ? bestDx
      : Math.round(movingBounds.x / step) * step - movingBounds.x;
  const dy =
    bestDy !== null
      ? bestDy
      : Math.round(movingBounds.y / step) * step - movingBounds.y;

  return { dx, dy, guides };
}
