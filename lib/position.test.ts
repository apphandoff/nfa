import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInsertPosition,
  hasTightGap,
  positionAtBottom,
  positionAtTop,
  renumberItems,
} from './position';

test('positionAtBottom returns 1000 for empty and max + 1000 for non-empty', () => {
  assert.equal(positionAtBottom([]), 1000);
  assert.equal(
    positionAtBottom([
      { id: 'a', position: 1000 },
      { id: 'b', position: 2500 },
    ]),
    3500
  );
});

test('computeInsertPosition inserts at midpoint between neighbors', () => {
  const items = [
    { id: 'a', position: 1000 },
    { id: 'b', position: 2000 },
    { id: 'c', position: 3000 },
  ];
  const res = computeInsertPosition(items, 1);
  assert.equal(res.position, 1500);
  assert.equal(res.needsRenumber, false);
});

test('computeInsertPosition flags tight gaps under 1e-4', () => {
  const items = [
    { id: 'a', position: 1000 },
    { id: 'b', position: 1000.00015 },
  ];
  assert.equal(hasTightGap(items), false);
  const res = computeInsertPosition(items, 1);
  assert.equal(res.needsRenumber, true);
  assert.equal(
    hasTightGap([
      { id: 'a', position: 1000 },
      { id: 'b', position: 1000.00005 },
    ]),
    true
  );
});

test('positionAtTop inserts before first item and flags tight gap near 0', () => {
  const normal = positionAtTop([{ id: 'a', position: 1000 }]);
  assert.equal(normal.position, 500);
  assert.equal(normal.needsRenumber, false);

  const tight = positionAtTop([{ id: 'a', position: 0.0001 }]);
  assert.equal(tight.needsRenumber, true);
});

test('renumberItems renumbers sequentially to multiples of 1000', () => {
  const renumbered = renumberItems([
    { id: 'a', position: 1.00001 },
    { id: 'b', position: 1.00002 },
    { id: 'c', position: 1.00003 },
  ]);
  assert.deepEqual(
    renumbered.map((x) => x.position),
    [1000, 2000, 3000]
  );
});
