import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftBlocker, emptyDraft, equalShares, isConfirmation, mergeAgentPatch } from '../app/paymates-ui/agent/draft.js';

const people = [
  { id: 'a', name: 'Lan Nguyễn' },
  { id: 'b', name: 'Trần Bình' },
  { id: 'c', name: 'Đỗ Minh' },
  { id: 'd', name: 'Lan Trần' },
];

test('keeps an ambiguous payer unresolved and updates only the corrected field', () => {
  const draft = mergeAgentPatch(emptyDraft, {
    title: 'Cà phê', amountVnd: 185000, payer: 'Lan', participants: ['Lan Nguyễn', 'Bình', 'mình'],
  }, 'add_invoice', people, 'c');
  assert.match(draftBlocker(draft, 'add_invoice') ?? '', /người trả/);
  assert.equal(draft.payerId, '');
  assert.deepEqual(draft.participantIds, ['a', 'b', 'c']);

  const corrected = mergeAgentPatch(draft, { title: null, payer: 'Bình' }, 'add_invoice', people, 'c');
  assert.equal(corrected.payerId, 'b');
  assert.equal(corrected.title, 'Cà phê');
  assert.equal(corrected.amount, '185000');
  assert.equal(draftBlocker(corrected, 'add_invoice'), null);
  assert.deepEqual(equalShares(185000, ['c', 'b', 'a']), [
    { id: 'a', amount: 61667 }, { id: 'b', amount: 61667 }, { id: 'c', amount: 61666 },
  ]);
});

test('accepts a complete activity in one turn and recognizes an explicit Vietnamese confirmation only', () => {
  const draft = mergeAgentPatch(emptyDraft, { title: 'Đà Lạt', members: ['Lan Nguyễn', 'Bình'] }, 'create_activity', people, 'c');
  assert.equal(draftBlocker(draft, 'create_activity'), null);
  assert.equal(isConfirmation('Đồng ý.'), true);
  assert.equal(isConfirmation('Không, xác nhận sau khi sửa người trả thành Lan'), false);
});
