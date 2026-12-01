import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleStatus,
  getDoneTasks,
  groupOpenTasksExcludingHero,
  selectHeroTask,
} from './tasks-logic';
import type { Task } from './types';

function makeTask(overrides: Partial<Task> & Pick<Task, 'id' | 'status' | 'position'>): Task {
  return {
    title: `task ${overrides.id}`,
    completed_at: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

test('selectHeroTask picks first open task in now -> next -> later priority order', () => {
  const tasks: Task[] = [
    makeTask({ id: 'w1', status: 'waiting', position: 100 }),
    makeTask({ id: 'l1', status: 'later', position: 1000 }),
    makeTask({ id: 'n2', status: 'next', position: 2000 }),
    makeTask({ id: 'n1', status: 'next', position: 1000 }),
  ];

  assert.equal(selectHeroTask(tasks)?.id, 'n1');

  const withNow = [...tasks, makeTask({ id: 'now1', status: 'now', position: 500 })];
  assert.equal(selectHeroTask(withNow)?.id, 'now1');
});

test('selectHeroTask never promotes waiting or completed tasks to hero', () => {
  const tasks: Task[] = [
    makeTask({ id: 'w1', status: 'waiting', position: 100 }),
    makeTask({
      id: 'done1',
      status: 'now',
      position: 50,
      completed_at: '2026-12-01T01:00:00Z',
    }),
  ];

  assert.equal(selectHeroTask(tasks), null);
});

test('groupOpenTasksExcludingHero lifts hero out of its section and preserves position sort', () => {
  const tasks: Task[] = [
    makeTask({ id: 'now2', status: 'now', position: 2000 }),
    makeTask({ id: 'now1', status: 'now', position: 1000 }),
    makeTask({ id: 'next1', status: 'next', position: 1000 }),
    makeTask({ id: 'wait1', status: 'waiting', position: 1000 }),
    makeTask({
      id: 'done1',
      status: 'next',
      position: 500,
      completed_at: '2026-12-01T02:00:00Z',
    }),
  ];

  const hero = selectHeroTask(tasks);
  assert.equal(hero?.id, 'now1');

  const groups = groupOpenTasksExcludingHero(tasks, hero?.id ?? null);
  assert.deepEqual(
    groups.now.map((t) => t.id),
    ['now2']
  );
  assert.deepEqual(
    groups.next.map((t) => t.id),
    ['next1']
  );
  assert.deepEqual(
    groups.later.map((t) => t.id),
    []
  );
  assert.deepEqual(
    groups.waiting.map((t) => t.id),
    ['wait1']
  );
});

test('getDoneTasks returns completed tasks newest first and cycleStatus wraps cleanly', () => {
  const tasks: Task[] = [
    makeTask({
      id: 'd1',
      status: 'next',
      position: 1000,
      completed_at: '2026-12-01T01:00:00Z',
    }),
    makeTask({
      id: 'd2',
      status: 'now',
      position: 2000,
      completed_at: '2026-12-01T03:00:00Z',
    }),
    makeTask({ id: 'open1', status: 'next', position: 1000 }),
  ];

  assert.deepEqual(
    getDoneTasks(tasks).map((t) => t.id),
    ['d2', 'd1']
  );
  assert.equal(cycleStatus('now'), 'next');
  assert.equal(cycleStatus('next'), 'later');
  assert.equal(cycleStatus('later'), 'waiting');
  assert.equal(cycleStatus('waiting'), 'now');
});
