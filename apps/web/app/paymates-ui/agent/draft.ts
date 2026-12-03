export type Intent = 'create_activity' | 'add_invoice';

export interface PersonOption {
  id: string;
  name: string;
  phone?: string;
}

export interface AgentPatch {
  title: string | null;
  merchantName?: string | null;
  amountVnd?: number | null;
  payer?: string | null;
  participants?: string[] | null;
  allParticipants?: boolean | null;
  members?: string[] | null;
  needsDetailedForm?: boolean | null;
}

export interface Draft {
  title: string;
  amount: string;
  merchantName: string;
  payerId: string;
  payerMention: string;
  participantIds: string[];
  unresolved: string[];
  newMemberNames: string[];
  needsDetailedForm: boolean;
}

export const emptyDraft: Draft = {
  title: '', amount: '', merchantName: '', payerId: '', payerMention: '',
  participantIds: [], unresolved: [], newMemberNames: [], needsDetailedForm: false,
};

export function normalizeName(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replaceAll('đ', 'd').trim().replace(/\s+/g, ' ');
}

export function matchPeople(mention: string, people: PersonOption[], actorId: string) {
  const key = normalizeName(mention);
  if (!key) return [];
  if (['mình', 'tôi', 'bản thân tôi'].includes(mention.trim().toLowerCase())) {
    return people.filter(({ id }) => id === actorId);
  }
  const exact = people.filter(({ name }) => normalizeName(name) === key);
  return exact.length ? exact : people.filter(({ name }) => normalizeName(name).split(' ').includes(key));
}

export function mergeAgentPatch(
  draft: Draft, patch: AgentPatch, intent: Intent, people: PersonOption[], actorId: string,
): Draft {
  const next = { ...draft };
  if (patch.title !== null) next.title = patch.title;
  if (patch.needsDetailedForm != null) next.needsDetailedForm = patch.needsDetailedForm;
  if (patch.amountVnd != null) next.amount = String(patch.amountVnd);
  if (patch.merchantName != null) next.merchantName = patch.merchantName;
  if (patch.payer != null) {
    const matches = matchPeople(patch.payer, people, actorId);
    next.payerId = matches.length === 1 ? matches[0].id : '';
    next.payerMention = next.payerId ? '' : patch.payer;
  }
  const mentions = intent === 'create_activity' ? patch.members : patch.participants;
  if (patch.allParticipants && intent === 'add_invoice') {
    next.participantIds = people.map(({ id }) => id);
    next.unresolved = [];
  } else if (mentions != null) {
    const ids = new Set<string>();
    const unresolved = new Set<string>();
    for (const mention of mentions) {
      const matches = matchPeople(mention, people, actorId);
      if (matches.length === 1) ids.add(matches[0].id);
      else unresolved.add(mention.trim());
    }
    next.participantIds = [...ids];
    next.unresolved = [...unresolved].filter(Boolean);
    next.newMemberNames = [];
  }
  return next;
}

export function vndAmount(value: string) {
  const amount = Number(value);
  return /^\d+$/.test(value) && Number.isInteger(amount) && amount > 0 && amount <= 2_147_483_647 ? amount : null;
}

export function draftBlocker(draft: Draft, intent: Intent): string | null {
  if (draft.needsDetailedForm) return 'Yêu cầu này cần biểu mẫu có chi tiết hóa đơn.';
  if (!draft.title.trim()) return intent === 'create_activity' ? 'Điền tên hoạt động.' : 'Điền tên hóa đơn.';
  if (intent === 'add_invoice' && vndAmount(draft.amount) === null) return 'Điền tổng tiền hợp lệ bằng đồng.';
  if (intent === 'add_invoice' && !draft.payerId) return draft.payerMention
    ? `Chọn đúng người trả cho “${draft.payerMention}”.` : 'Chọn người trả.';
  if (draft.unresolved.length) return `Xác định thành viên “${draft.unresolved[0]}”.`;
  if (!draft.participantIds.length && !draft.newMemberNames.length) return 'Chọn người tham gia.';
  return null;
}

export function equalShares(amount: number, participantIds: string[]) {
  const ids = [...new Set(participantIds)].sort();
  const share = Math.floor(amount / ids.length);
  return ids.map((id, index) => ({ id, amount: share + (index < amount % ids.length ? 1 : 0) }));
}

export function isConfirmation(text: string) {
  return /^(xac nhan|dong y)$/.test(normalizeName(text).replace(/[.!?]+$/, '').trim());
}
