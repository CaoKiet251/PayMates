import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoiceAllocationLines, memberShare } from '../app/paymates-ui/invoice-allocation.js';
import type { Invoice } from '../app/paymates-ui/types.js';

const invoice: Invoice = {
  id: 'invoice', code: 'HD-1', title: 'Hóa đơn', amount: 100001,
  payerId: 'b', payerName: 'B', participantIds: ['c', 'b', 'a'], status: 'approved', icon: 'receipt_long', items: [],
};

test('an invoice without items assigns every đồng to its participants', () => {
  const [line] = invoiceAllocationLines(invoice);
  assert.deepEqual(['a', 'b', 'c', 'outside'].map((id) => memberShare(line, id)), [33334, 33334, 33333, undefined]);
});

test('item allocations inherit invoice participants and fall back to the invoice when totals differ', () => {
  const item = { id: 'item', name: 'Món', amount: invoice.amount, participantIds: [] };
  const [line] = invoiceAllocationLines({ ...invoice, items: [item] });
  assert.deepEqual(line, { ...item, participantIds: invoice.participantIds });
  const [fallback] = invoiceAllocationLines({ ...invoice, items: [{ ...item, amount: 90000, participantIds: ['b'] }] });
  assert.equal(fallback.amount, invoice.amount);
  assert.equal(memberShare(fallback, 'a'), 33334);
});
