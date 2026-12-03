import type { ApiActivityDraft, ApiReceiptDraft } from '../api';
import { getInitials } from '../data/seedData';
import { invoiceAllocationLines, memberShare } from '../invoice-allocation';
import type { Activity, Invoice, MemberSettlement, SavedIdentity } from '../types';

export function buildCreateActivityDraft(
  draft: ApiActivityDraft,
  uploads: ApiReceiptDraft[],
  ownerName: string,
  selectedNames: string[],
  identities: SavedIdentity[],
  groupName?: string,
): Activity {
  const names = new Map<string, string>();
  for (const name of [ownerName, ...selectedNames]) {
    const trimmed = name.trim();
    if (trimmed && !names.has(trimmed.toLowerCase())) names.set(trimmed.toLowerCase(), trimmed);
  }
  const selected = [...names.keys()];
  for (const member of draft.members) {
    const name = member.name.trim();
    const key = name.toLowerCase();
    if (!key || names.has(key)) continue;
    const identity = identities.find((person) => person.id === member.personId || person.name.toLowerCase() === key);
    const matches = selected.filter((selectedName) => selectedName.split(/\s+/).includes(key));
    if (!identity && matches.length === 1) continue;
    const canonicalName = identity?.name ?? name;
    if (!names.has(canonicalName.toLowerCase())) names.set(canonicalName.toLowerCase(), canonicalName);
  }
  const members: MemberSettlement[] = Array.from(names.values(), (name, index) => {
    const identity = identities.find((person) => person.name.toLowerCase() === name.toLowerCase());
    return {
      id: identity?.id ?? `draft-member-${index}`,
      name,
      initials: getInitials(name),
      phone: identity?.phone ?? '',
      role: index === 0 ? 'organizer' : 'member',
      advancePaid: 0,
      shouldPay: 0,
      netBalance: 0,
      paidStatus: 'settled',
    };
  });
  const owner = members[0];
  const resolveMember = (name: string) => {
    const normalizedName = name.trim().toLowerCase();
    if (!normalizedName) return undefined;
    const exact = members.find((member) => member.name.toLowerCase() === normalizedName);
    if (exact) return exact;
    const matches = members.filter((member) => member.name.toLowerCase().split(/\s+/).includes(normalizedName));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const allMemberIds = members.map((member) => member.id);
  const participantIds = (participantNames: string[], fallback: string[]) => {
    const ids = participantNames.flatMap((name) => {
      const member = resolveMember(name);
      return member ? [member.id] : [];
    });
    return ids.length ? [...new Set(ids)] : fallback;
  };
  const receiptSources = [...draft.receipts, ...uploads.map((receipt) => ({
    ...receipt,
    payerName: null,
    participantNames: [],
    items: receipt.items.map((item) => ({ ...item, participantNames: [] })),
  }))];
  const invoices = receiptSources.filter((receipt) => receipt.title.trim() && Math.round(receipt.amount) > 0).map<Invoice>((receipt, index) => {
    const payer = resolveMember(receipt.payerName ?? '') ?? owner;
    const invoiceParticipants = participantIds(receipt.participantNames, allMemberIds);
    return {
      id: `draft-invoice-${index}`,
      code: `HĐ #${index + 1}`,
      title: receipt.title.trim(),
      merchantName: receipt.merchantName || undefined,
      amount: Math.round(receipt.amount),
      payerId: payer.id,
      payerName: payer.name,
      participantIds: invoiceParticipants,
      status: draft.status === 'clarification' && index === 0 ? 'clarification' : 'approved',
      icon: 'receipt_long',
      items: receipt.items.filter((item) => item.name.trim() && item.amount >= 0).map((item, itemIndex) => ({
        id: `draft-item-${index}-${itemIndex}`,
        name: item.name.trim(),
        amount: Math.round(item.amount),
        participantIds: participantIds(item.participantNames, invoiceParticipants),
        icon: 'restaurant',
      })),
    };
  });

  for (const invoice of invoices) {
    const lines = invoiceAllocationLines(invoice);
    for (const member of members) {
      if (member.id === invoice.payerId) member.advancePaid += invoice.amount;
      member.shouldPay += lines.reduce((sum, line) => sum + (memberShare(line, member.id) ?? 0), 0);
    }
  }
  for (const member of members) {
    member.netBalance = member.advancePaid - member.shouldPay;
    member.amountDue = Math.max(0, -member.netBalance);
    member.paidStatus = member.amountDue > 0 ? 'unpaid' : 'settled';
  }
  const totalCost = invoices.reduce((sum, invoice) => sum + invoice.amount, 0);
  const settledCount = members.filter((member) => member.paidStatus === 'settled').length;

  return {
    id: 'draft',
    title: draft.title.trim() || 'Hoạt động nhóm mới',
    groupName: draft.groupName || groupName || `Nhóm ${members.length} thành viên`,
    dateRange: draft.dateRange || '',
    organizerName: owner.name,
    organizerPhone: owner.phone,
    bankName: '',
    bankAccount: '',
    bankHolder: '',
    shareSlug: '',
    status: draft.status === 'clarification' || draft.status === 'settlement' ? draft.status : 'active',
    icon: draft.icon || 'auto_awesome',
    totalCost,
    advancePaid: totalCost,
    needToRecover: members.reduce((sum, member) => sum + (member.amountDue ?? 0), 0),
    collectedAmount: 0,
    settledCount,
    totalMembers: members.length,
    progressPercent: Math.round((settledCount / members.length) * 100),
    aiNoticeDesc: draft.summaryDescription,
    members,
    invoices,
  };
}
