import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMerge } from '../src/sync.js';

const note = (id, updatedTimestamp) => ({ id, updatedTimestamp, title: `t-${id}` });

test('planMerge upserts remote notes newer than local', () => {
  const local = [note('a', 100), note('b', 100)];
  const remote = [note('a', 200), note('c', 50)];
  const plan = planMerge(local, remote, []);
  assert.deepEqual(plan.toUpsert.map((n) => n.id).sort(), ['a', 'c']);
  assert.deepEqual(plan.toDelete, []);
});

test('planMerge keeps local notes newer than remote', () => {
  const local = [note('a', 300)];
  const remote = [note('a', 200)];
  const plan = planMerge(local, remote, []);
  assert.deepEqual(plan.toUpsert, []);
});

test('planMerge deletes local notes that have a tombstone', () => {
  const local = [note('a', 100), note('b', 100)];
  const plan = planMerge(local, [], ['a', 'missing']);
  assert.deepEqual(plan.toDelete, ['a']);
});

test('planMerge never resurrects a tombstone from an older remote copy', () => {
  // A deleted note must stay deleted even if a stale device still has it:
  // the tombstone wins because the pulled batch carries deletedIds, and any
  // older non-tombstone copy is not newer than the local tombstone time.
  const local = [note('a', 500)];
  const remote = [note('a', 100)];
  const plan = planMerge(local, remote, ['a']);
  assert.deepEqual(plan.toUpsert, []);
  assert.deepEqual(plan.toDelete, ['a']);
});
