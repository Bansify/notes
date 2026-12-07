import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateNote, rowToNote } from '../src/notes.js';
import { HttpError } from '../src/http.js';

const base = {
  id: 'note-1',
  title: 'Hello',
  category: 'Dev',
  color: 'blue',
  icon: 'code',
  pinned: true,
  archived: false,
  trashed: false,
  locked: false,
  checklistTitle: 'Steps',
  checklist: [{ id: 'c1', text: 'Ship it', checked: false }],
  body: 'Body text',
  callouts: [{ id: 'k1', label: 'Note', code: 'x' }],
  tags: ['a', 'b'],
  attachments: [],
  voiceMemos: [],
  updatedTimestamp: 1765031640000,
};

test('validateNote normalises a valid note', () => {
  const note = validateNote(base);
  assert.equal(note.id, 'note-1');
  assert.equal(note.title, 'Hello');
  assert.equal(note.category, 'Dev');
  assert.equal(note.pinned, 1);
  assert.equal(note.checklist.length, 1);
  assert.equal(note.updatedTimestamp, 1765031640000);
});

test('validateNote rejects a missing id', () => {
  assert.throws(() => validateNote({ title: 'x' }), (err) => err instanceof HttpError && err.code === 'invalid_note_id');
  assert.throws(() => validateNote(null), (err) => err instanceof HttpError && err.code === 'invalid_note');
});

test('validateNote falls back for unknown category/color', () => {
  const note = validateNote({ ...base, category: 'Nope', color: 'Nope' });
  assert.equal(note.category, 'Product');
  assert.equal(note.color, 'surface');
});

test('validateNote caps oversized fields instead of storing them', () => {
  const note = validateNote({ ...base, title: 'x'.repeat(5000), body: 'y'.repeat(300_000) });
  assert.equal(note.title.length, 500);
  assert.equal(note.body.length, 200_000);
});

test('rowToNote maps a D1 row back to the frontend shape', () => {
  const row = {
    id: 'note-1',
    title: 'Hello',
    category: 'Dev',
    color: 'blue',
    icon: 'code',
    pinned: 1,
    archived: 0,
    trashed: 0,
    locked: 0,
    checklist_title: 'Steps',
    checklist_json: JSON.stringify([{ id: 'c1', text: 'Ship it', checked: false }]),
    body: 'Body text',
    callouts_json: '[]',
    tags_json: JSON.stringify(['a']),
    attachments_json: '[]',
    voice_memos_json: '[]',
    updated_at: new Date(1765031640000).toISOString(),
  };
  const note = rowToNote(row);
  assert.equal(note.id, 'note-1');
  assert.equal(note.pinned, true);
  assert.equal(note.checklist[0].text, 'Ship it');
  assert.equal(note.updatedTimestamp, 1765031640000);
  assert.equal(rowToNote(null), null);
});
