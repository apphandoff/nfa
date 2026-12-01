import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLinePath,
  getGeoPath,
  getShapeWorldOrigin,
  hitTestPoint,
  resolveArrowGeometry,
  screenToWorld,
  worldToScreen,
} from './geometry';
import {
  TLDRAW_GEO_VARIANTS,
  type TLArrowShape,
  type TLRecord,
} from './tldraw-types';

test('screenToWorld and worldToScreen are exact inverses', () => {
  const camera = { x: -125.5, y: 84.25, z: 1.75 };
  const pt = { x: 420, y: 310 };
  const world = screenToWorld(pt, camera);
  const back = worldToScreen(world, camera);
  assert.ok(Math.abs(back.x - pt.x) < 1e-6);
  assert.ok(Math.abs(back.y - pt.y) < 1e-6);
});

test('getShapeWorldOrigin accumulates nested frame and group coordinates', () => {
  const records: Record<string, TLRecord> = {
    'page:page': { id: 'page:page', typeName: 'page', name: 'P1', index: 'a1', meta: {} },
    'shape:frame': {
      id: 'shape:frame',
      typeName: 'shape',
      type: 'frame',
      parentId: 'page:page',
      x: 100,
      y: 50,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: { w: 400, h: 300, name: 'F', color: 'black' },
    },
    'shape:group': {
      id: 'shape:group',
      typeName: 'shape',
      type: 'group',
      parentId: 'shape:frame',
      x: 20,
      y: 30,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: {},
    },
    'shape:child': {
      id: 'shape:child',
      typeName: 'shape',
      type: 'geo',
      parentId: 'shape:group',
      x: 15,
      y: 25,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: {
        w: 80,
        h: 40,
        geo: 'rectangle',
        dash: 'solid',
        url: '',
        scale: 1,
        color: 'black',
        labelColor: 'black',
        fill: 'none',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
      },
    },
  };

  const origin = getShapeWorldOrigin(records['shape:child'] as never, records);
  assert.deepEqual(origin, { x: 135, y: 105 });
});

test('resolveArrowGeometry dynamically follows moved target shapes via binding records', () => {
  const records: Record<string, TLRecord> = {
    'page:page': { id: 'page:page', typeName: 'page', name: 'P1', index: 'a1', meta: {} },
    'shape:a': {
      id: 'shape:a',
      typeName: 'shape',
      type: 'geo',
      parentId: 'page:page',
      x: 0,
      y: 0,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: {
        w: 100,
        h: 100,
        geo: 'rectangle',
        dash: 'solid',
        url: '',
        scale: 1,
        color: 'black',
        labelColor: 'black',
        fill: 'none',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
      },
    },
    'shape:b': {
      id: 'shape:b',
      typeName: 'shape',
      type: 'geo',
      parentId: 'page:page',
      x: 300,
      y: 0,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a2',
      meta: {},
      props: {
        w: 100,
        h: 100,
        geo: 'rectangle',
        dash: 'solid',
        url: '',
        scale: 1,
        color: 'black',
        labelColor: 'black',
        fill: 'none',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
      },
    },
    'shape:arrow': {
      id: 'shape:arrow',
      typeName: 'shape',
      type: 'arrow',
      parentId: 'page:page',
      x: 50,
      y: 50,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a3',
      meta: {},
      props: {
        kind: 'arc',
        elbowMidPoint: 0.5,
        dash: 'solid',
        size: 'm',
        fill: 'none',
        color: 'black',
        labelColor: 'black',
        bend: 0,
        start: { x: 0, y: 0 },
        end: { x: 250, y: 0 },
        arrowheadStart: 'none',
        arrowheadEnd: 'arrow',
        labelPosition: 0.5,
        font: 'sans',
        scale: 1,
      },
    },
    'binding:start': {
      id: 'binding:start',
      typeName: 'binding',
      type: 'arrow',
      fromId: 'shape:arrow',
      toId: 'shape:a',
      props: {
        terminal: 'start',
        normalizedAnchor: { x: 0.5, y: 0.5 },
        isExact: false,
        isPrecise: true,
      },
      meta: {},
    },
    'binding:end': {
      id: 'binding:end',
      typeName: 'binding',
      type: 'arrow',
      fromId: 'shape:arrow',
      toId: 'shape:b',
      props: {
        terminal: 'end',
        normalizedAnchor: { x: 0.5, y: 0.5 },
        isExact: false,
        isPrecise: true,
      },
      meta: {},
    },
  };

  const before = resolveArrowGeometry(records['shape:arrow'] as TLArrowShape, records);
  assert.ok(before.end.x < 300 && before.end.x >= 290);

  // Move target shape B without mutating arrow record
  (records['shape:b'] as { x: number; y: number }).x = 600;
  (records['shape:b'] as { x: number; y: number }).y = 200;

  const after = resolveArrowGeometry(records['shape:arrow'] as TLArrowShape, records);
  assert.ok(after.end.x > 550);
  assert.ok(after.end.y > 180);
});

test('buildLinePath sorts keyed points by fractional index ascending', () => {
  const path = buildLinePath(
    {
      k2: { id: 'k2', index: 'a2', x: 50, y: 10 },
      k0: { id: 'k0', index: 'a0', x: 0, y: 0 },
      k1: { id: 'k1', index: 'a1', x: 25, y: 5 },
    },
    'line'
  );
  assert.equal(path, 'M 0.00 0.00 L 25.00 5.00 L 50.00 10.00');
});

test('getGeoPath produces valid non-empty SVG path for all 20 tldraw geo variants', () => {
  for (const variant of TLDRAW_GEO_VARIANTS) {
    const d = getGeoPath(variant, 120, 80);
    assert.ok(d.startsWith('M '), `variant ${variant} should start with M`);
    assert.ok(d.endsWith('Z'), `variant ${variant} should close path`);
  }
});

test('hitTestPoint respects z-order (higher fractional index wins)', () => {
  const records: Record<string, TLRecord> = {
    'page:page': { id: 'page:page', typeName: 'page', name: 'P1', index: 'a1', meta: {} },
    'shape:bottom': {
      id: 'shape:bottom',
      typeName: 'shape',
      type: 'geo',
      parentId: 'page:page',
      x: 0,
      y: 0,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: {
        w: 100,
        h: 100,
        geo: 'rectangle',
        dash: 'solid',
        url: '',
        scale: 1,
        color: 'black',
        labelColor: 'black',
        fill: 'none',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
      },
    },
    'shape:top': {
      id: 'shape:top',
      typeName: 'shape',
      type: 'geo',
      parentId: 'page:page',
      x: 20,
      y: 20,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a2',
      meta: {},
      props: {
        w: 100,
        h: 100,
        geo: 'rectangle',
        dash: 'solid',
        url: '',
        scale: 1,
        color: 'blue',
        labelColor: 'blue',
        fill: 'none',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
      },
    },
  };

  const hit = hitTestPoint({ x: 50, y: 50 }, records, 'page:page', 1);
  assert.equal(hit?.id, 'shape:top');
});
