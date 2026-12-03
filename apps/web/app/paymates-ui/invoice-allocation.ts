import type { Invoice, InvoiceItem, ReceiptShare } from './types';
import { equalShares } from './agent/draft';

export function fixedShareTotal(shares: ReceiptShare[]) {
  return shares.reduce((total, part) => total + part.amount, 0);
}

export function lineShares(amount: number, participantIds: string[], shares?: ReceiptShare[]) {
  return shares ?? equalShares(amount, participantIds).map(({ id, amount }) => ({ personId: id, amount }));
}

export function invoiceAllocationLines(invoice: Invoice): InvoiceItem[] {
  const items = invoice.items.map((item) => ({
    ...item,
    participantIds: item.participantIds.length ? item.participantIds : invoice.participantIds,
  }));
  const consistent = invoice.amount > 0 && items.every((item) => item.amount >= 0 && item.participantIds.length > 0 &&
    (!item.shares || fixedShareTotal(item.shares) === item.amount))
    && items.reduce((sum, item) => sum + item.amount, 0) === invoice.amount;
  return consistent ? items : [{
    id: 'total',
    name: invoice.title,
    amount: invoice.amount,
    participantIds: invoice.participantIds,
    shares: invoice.shares,
    icon: invoice.icon,
  }];
}

export function memberShare(line: InvoiceItem, memberId: string): number | undefined {
  return lineShares(line.amount, line.participantIds, line.shares).find(({ personId }) => personId === memberId)?.amount;
}
