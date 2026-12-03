import type { Invoice, InvoiceItem } from './types';

export function invoiceAllocationLines(invoice: Invoice): InvoiceItem[] {
  const items = invoice.items.map((item) => ({
    ...item,
    participantIds: item.participantIds.length ? item.participantIds : invoice.participantIds,
  }));
  const consistent = invoice.amount > 0 && items.every((item) => item.amount >= 0 && item.participantIds.length > 0)
    && items.reduce((sum, item) => sum + item.amount, 0) === invoice.amount;
  return consistent ? items : [{
    id: 'total',
    name: invoice.title,
    amount: invoice.amount,
    participantIds: invoice.participantIds,
    icon: invoice.icon,
  }];
}

export function memberShare(line: InvoiceItem, memberId: string): number | undefined {
  const participants = [...line.participantIds].sort();
  const index = participants.indexOf(memberId);
  if (index < 0) return undefined;
  const share = Math.floor(line.amount / participants.length);
  const remainder = line.amount - share * participants.length;
  return share + (index < remainder ? 1 : 0);
}
