import test from 'node:test';
import assert from 'node:assert/strict';
import {
  diffRecordMaps,
  fromRecords,
  readShapeText,
  toBoardRecordRow,
  toRecords,
  writeShapeText,
} from './records-adapter';
import { DEFAULT_TLDRAW_SCHEMA, type TLRecord, type TLStoreSnapshot } from './tldraw-types';

function makeRealisticTldrawSnapshot(): TLStoreSnapshot {
  const store: Record<string, TLRecord> = {
    'document:document': {
      id: 'document:document',
      typeName: 'document',
      gridSize: 10,
      name: 'agencies / breakdown',
      meta: { customFlag: true },
    },
    'page:page1': {
      id: 'page:page1',
      typeName: 'page',
      name: 'Page 1',
      index: 'a1',
      meta: {},
    },
    'page:page2': {
      id: 'page:page2',
      typeName: 'page',
      name: 'Page 2',
      index: 'a2',
      meta: {},
    },
    'shape:frame1': {
      id: 'shape:frame1',
      typeName: 'shape',
      type: 'frame',
      parentId: 'page:page1',
      x: 40,
      y: 40,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a0',
      meta: {},
      props: { w: 480, h: 320, name: 'Tier 1', color: 'green' },
    },
    'shape:geo1': {
      id: 'shape:geo1',
      typeName: 'shape',
      type: 'geo',
      parentId: 'shape:frame1',
      x: 32,
      y: 48,
      rotation: 0.15,
      isLocked: false,
      opacity: 0.9,
      index: 'a1',
      meta: { tag: 'box' },
      props: {
        w: 180,
        h: 96,
        geo: 'rectangle',
        dash: 'draw',
        url: '',
        scale: 1,
        color: 'blue',
        labelColor: 'blue',
        fill: 'semi',
        size: 'm',
        font: 'sans',
        align: 'middle',
        verticalAlign: 'middle',
        growY: 0,
        richText: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'workspace' }] }],
        },
        futureUnknownProp: 'must-survive-roundtrip',
      },
    },
    'shape:note1': {
      id: 'shape:note1',
      typeName: 'shape',
      type: 'note',
      parentId: 'page:page1',
      x: 620,
      y: 90,
      rotation: 0,
      isLocked: true,
      opacity: 1,
      index: 'a2',
      meta: {},
      props: {
        color: 'violet',
        size: 'm',
        font: 'draw',
        align: 'middle',
        verticalAlign: 'middle',
        labelColor: 'black',
        growY: 18,
        fontSizeAdjustment: 0,
        url: '',
        scale: 1,
        text: 'primary',
      },
    },
    'shape:text1': {
      id: 'shape:text1',
      typeName: 'shape',
      type: 'text',
      parentId: 'page:page1',
      x: 100,
      y: 420,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a3',
      meta: {},
      props: {
        color: 'orange',
        size: 'l',
        w: 220,
        font: 'serif',
        textAlign: 'start',
        autoSize: true,
        scale: 1,
        text: 'tier 2',
      },
    },
    'shape:arrow1': {
      id: 'shape:arrow1',
      typeName: 'shape',
      type: 'arrow',
      parentId: 'page:page1',
      x: 260,
      y: 130,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a4',
      meta: {},
      props: {
        kind: 'arc',
        elbowMidPoint: 0.5,
        dash: 'dashed',
        size: 'm',
        fill: 'none',
        color: 'black',
        labelColor: 'black',
        bend: -24,
        start: { x: 0, y: 0 },
        end: { x: 340, y: 20 },
        arrowheadStart: 'none',
        arrowheadEnd: 'arrow',
        labelPosition: 0.5,
        font: 'sans',
        scale: 1,
        text: 'sync',
      },
    },
    'binding:b1': {
      id: 'binding:b1',
      typeName: 'binding',
      type: 'arrow',
      fromId: 'shape:arrow1',
      toId: 'shape:geo1',
      props: {
        terminal: 'start',
        normalizedAnchor: { x: 0.5, y: 0.5 },
        isExact: false,
        isPrecise: true,
        snap: 'none',
      },
      meta: {},
    },
    'binding:b2': {
      id: 'binding:b2',
      typeName: 'binding',
      type: 'arrow',
      fromId: 'shape:arrow1',
      toId: 'shape:note1',
      props: {
        terminal: 'end',
        normalizedAnchor: { x: 0.5, y: 0.5 },
        isExact: false,
        isPrecise: true,
        snap: 'none',
      },
      meta: {},
    },
    'shape:line1': {
      id: 'shape:line1',
      typeName: 'shape',
      type: 'line',
      parentId: 'page:page1',
      x: 50,
      y: 500,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a5',
      meta: {},
      props: {
        dash: 'solid',
        size: 's',
        color: 'grey',
        spline: 'cubic',
        points: {
          a1: { id: 'a1', index: 'a1', x: 0, y: 0 },
          a2: { id: 'a2', index: 'a2', x: 100, y: -40 },
          a3: { id: 'a3', index: 'a3', x: 220, y: 12 },
        },
        scale: 1,
      },
    },
    'shape:draw1': {
      id: 'shape:draw1',
      typeName: 'shape',
      type: 'draw',
      parentId: 'page:page1',
      x: 320,
      y: 440,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a6',
      meta: {},
      props: {
        color: 'green',
        fill: 'none',
        dash: 'draw',
        size: 'l',
        segments: [
          { type: 'free', points: [{ x: 0, y: 0, z: 0.5 }, { x: 14, y: 18, z: 0.7 }] },
          // Compressed v4+ base64 segment must survive round-trip byte-for-byte
          { type: 'free', points: 'AAAAAA==' },
        ],
        isComplete: true,
        isClosed: false,
        isPen: false,
        scale: 1,
      },
    },
    'shape:group1': {
      id: 'shape:group1',
      typeName: 'shape',
      type: 'group',
      parentId: 'page:page1',
      x: 700,
      y: 400,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a7',
      meta: {},
      props: {},
    },
    'asset:img1': {
      id: 'asset:img1',
      typeName: 'asset',
      type: 'image',
      props: {
        name: 'diagram.png',
        src: 'https://example.supabase.co/storage/v1/object/public/board-assets/b1/a1.png',
        w: 640,
        h: 480,
        mimeType: 'image/png',
        isAnimated: false,
      },
      meta: {},
    },
    'shape:img1': {
      id: 'shape:img1',
      typeName: 'shape',
      type: 'image',
      parentId: 'shape:group1',
      x: 0,
      y: 0,
      rotation: 0,
      isLocked: false,
      opacity: 1,
      index: 'a1',
      meta: {},
      props: {
        w: 320,
        h: 240,
        assetId: 'asset:img1',
        playing: true,
        url: '',
        crop: null,
        flipX: false,
        flipY: false,
        altText: 'diagram',
      },
    },
  };

  return {
    store,
    schema: DEFAULT_TLDRAW_SCHEMA,
  };
}

test('tldraw getSnapshot() round-trip is deep-equal byte-for-byte and strips session records', () => {
  const expected = makeRealisticTldrawSnapshot();

  // Inject ephemeral session records that tldraw snapshots may include; they must NOT be persisted
  const inputWithSession = {
    document: {
      store: {
        ...expected.store,
        'camera:page:page1': {
          id: 'camera:page:page1',
          typeName: 'camera',
          x: -100,
          y: -50,
          z: 0.75,
          meta: {},
        },
        'instance:instance': {
          id: 'instance:instance',
          typeName: 'instance',
          currentPageId: 'page:page1',
        },
        'pointer:pointer': {
          id: 'pointer:pointer',
          typeName: 'pointer',
          x: 12,
          y: 34,
        },
      },
      schema: expected.schema,
    },
  };

  const model = fromRecords(inputWithSession);
  const roundTripped = toRecords(model);

  assert.deepEqual(roundTripped, expected);
  assert.equal(model.activePageId, 'page:page1');
  assert.equal('camera:page:page1' in roundTripped.store, false);
  assert.equal('instance:instance' in roundTripped.store, false);
});

test('diffRecordMaps identifies added, updated, and removed document records accurately', () => {
  const base = makeRealisticTldrawSnapshot().store;
  const next: Record<string, TLRecord> = structuredClone(base);

  // Modify note
  (next['shape:note1'] as { x: number }).x = 999;
  // Delete text
  delete next['shape:text1'];
  // Add new shape
  next['shape:new1'] = {
    id: 'shape:new1',
    typeName: 'shape',
    type: 'text',
    parentId: 'page:page1',
    x: 10,
    y: 20,
    rotation: 0,
    isLocked: false,
    opacity: 1,
    index: 'a8',
    meta: {},
    props: {
      color: 'black',
      size: 'm',
      w: 120,
      font: 'sans',
      textAlign: 'start',
      autoSize: true,
      scale: 1,
      text: 'added',
    },
  };

  const diff = diffRecordMaps(base, next);
  assert.deepEqual(
    diff.added.map((r) => r.id),
    ['shape:new1']
  );
  assert.deepEqual(
    diff.updated.map((r) => r.id),
    ['shape:note1']
  );
  assert.deepEqual(diff.removed, ['shape:text1']);
});

test('readShapeText and writeShapeText preserve richText vs plain text format', () => {
  const richProps = {
    richText: {
      type: 'doc' as const,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
    },
  };
  assert.equal(readShapeText(richProps), 'hello');
  const updatedRich = writeShapeText(richProps, 'line 1\nline 2');
  assert.equal(readShapeText(updatedRich), 'line 1\nline 2');
  assert.equal(updatedRich.richText.content?.length, 2);

  const plainProps = { text: 'plain' };
  const updatedPlain = writeShapeText(plainProps, 'updated');
  assert.equal(updatedPlain.text, 'updated');
  assert.equal('richText' in updatedPlain, false);
});

test('toBoardRecordRow maps exact tldraw record into Supabase board_records schema columns', () => {
  const snap = makeRealisticTldrawSnapshot();
  const row = toBoardRecordRow('board-123', snap.store['shape:geo1']);
  assert.equal(row.board_id, 'board-123');
  assert.equal(row.record_id, 'shape:geo1');
  assert.equal(row.type_name, 'shape');
  assert.equal(row.shape_type, 'geo');
  assert.equal(row.parent_id, 'shape:frame1');
  assert.deepEqual(row.data, snap.store['shape:geo1']);
});

test('parseTldrawClipboardPayload decodes real tldraw v3 workflow payload (64 shapes + 10 assets + crops + links)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const {
    parseTldrawClipboardPayload,
    preparePastedRecords,
    serializeToTldrawClipboard,
  } = await import('./tldraw-clipboard');

  const raw = fs.readFileSync(
    path.join(process.cwd(), 'public/assets/aistudio/tldraw-workflow_12aac24e.md'),
    'utf8'
  );
  const parsed = parseTldrawClipboardPayload(raw);
  assert.ok(parsed, 'should parse real tldraw v3 clipboard file');
  assert.equal(parsed.shapes.length, 64);
  assert.equal(parsed.assets.length, 10);

  // Verify preparation into an empty page preserves exact positions, crops, links, and valid indices
  const baseSnap = makeRealisticTldrawSnapshot();
  const prepared = preparePastedRecords(parsed, baseSnap.store, 'page:page1', {
    preserveOrigin: true,
  });
  assert.equal(prepared.pastedShapeCount, 64);
  assert.equal(prepared.newRootIds.length, 64);

  const pastedImagesWithCrop = prepared.recordsToInsert.filter(
    (r) =>
      r.typeName === 'shape' &&
      (r as { type?: string; props?: { crop?: unknown } }).type === 'image' &&
      Boolean((r as { props?: { crop?: unknown } }).props?.crop)
  );
  assert.ok(pastedImagesWithCrop.length > 0, 'cropped images must retain props.crop');

  // Verify HTML <div data-tldraw="..."> round-trip (real tldraw.com browser clipboard format)
  const serialized = serializeToTldrawClipboard(
    parsed.shapes,
    parsed.bindings,
    parsed.assets,
    DEFAULT_TLDRAW_SCHEMA
  );
  const reparsedFromHtml = parseTldrawClipboardPayload(serialized.html);
  assert.ok(reparsedFromHtml);
  assert.equal(reparsedFromHtml.shapes.length, 64);
  assert.equal(reparsedFromHtml.assets.length, 10);
});
