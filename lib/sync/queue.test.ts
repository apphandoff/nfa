import test from 'node:test';
import assert from 'node:assert/strict';
import { coalesceQueueOps, computeBackoffMs, type QueueOp } from './queue';

test('computeBackoffMs doubles from 1s and caps at 30s', () => {
  assert.equal(computeBackoffMs(0), 1000);
  assert.equal(computeBackoffMs(1), 2000);
  assert.equal(computeBackoffMs(2), 4000);
  assert.equal(computeBackoffMs(3), 8000);
  assert.equal(computeBackoffMs(4), 16000);
  assert.equal(computeBackoffMs(5), 30000);
  assert.equal(computeBackoffMs(10), 30000);
});

test('coalesceQueueOps merges insert+update and cancels insert+delete on same row', () => {
  let q: QueueOp[] = [];
  q = coalesceQueueOps(q, {
    opId: '1',
    table: 'tasks',
    kind: 'insert',
    rowId: 't1',
    payload: { id: 't1', title: 'draft', status: 'next', position: 1000 },
    createdAt: 1,
  });
  q = coalesceQueueOps(q, {
    opId: '2',
    table: 'tasks',
    kind: 'update',
    rowId: 't1',
    payload: { title: 'final', status: 'now' },
    createdAt: 2,
  });

  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'insert');
  if (q[0].kind === 'insert') {
    assert.equal(q[0].payload.title, 'final');
    assert.equal(q[0].payload.status, 'now');
    assert.equal(q[0].payload.position, 1000);
  }

  q = coalesceQueueOps(q, {
    opId: '3',
    table: 'tasks',
    kind: 'delete',
    rowId: 't1',
    createdAt: 3,
  });
  assert.equal(q.length, 0);
});

test('coalesceQueueOps merges successive updates and collapses update+delete to delete', () => {
  let q: QueueOp[] = [];
  q = coalesceQueueOps(q, {
    opId: '1',
    table: 'tasks',
    kind: 'update',
    rowId: 't2',
    payload: { title: 'renamed' },
    createdAt: 1,
  });
  q = coalesceQueueOps(q, {
    opId: '2',
    table: 'tasks',
    kind: 'update',
    rowId: 't2',
    payload: { status: 'later' },
    createdAt: 2,
  });

  assert.equal(q.length, 1);
  if (q[0].kind === 'update') {
    assert.deepEqual(q[0].payload, { title: 'renamed', status: 'later' });
  }

  q = coalesceQueueOps(q, {
    opId: '3',
    table: 'tasks',
    kind: 'delete',
    rowId: 't2',
    createdAt: 3,
  });
  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'delete');
});
