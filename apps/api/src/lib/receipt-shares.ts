import { z } from "zod";

export const vnd = z.number().int().min(0).max(2_147_483_647);
export const fixedSharesSchema = z.array(z.object({ personId: z.uuid(), amount: vnd }))
  .refine((shares) => new Set(shares.map(({ personId }) => personId)).size === shares.length);
export type FixedShare = z.infer<typeof fixedSharesSchema>[number];
type Participant = { personId: string; shareAmount?: number | null };

export function matchesFixedShares(amount: unknown, ids: string[], shares: FixedShare[]) {
  const members = new Set(ids);
  return vnd.safeParse(amount).success && members.size > 0 && members.size === ids.length &&
    shares.length === ids.length && new Set(shares.map(({ personId }) => personId)).size === ids.length &&
    shares.every((part) => members.has(part.personId)) &&
    shares.reduce((sum, part) => sum + part.amount, 0) === amount;
}

export function participantRows(ids: string[], shares?: FixedShare[]) {
  const amounts = new Map(shares?.map(({ personId, amount }) => [personId, amount]));
  return ids.map((personId) => ({ personId, shareAmount: amounts.get(personId) }));
}

export function hasFixedShares(participants: Participant[]) {
  return participants.some(({ shareAmount }) => shareAmount != null);
}

export function readFixedShares(participants: Participant[]) {
  return hasFixedShares(participants)
    ? participants.flatMap(({ personId, shareAmount }) => shareAmount != null ? [{ personId, amount: shareAmount }] : [])
    : undefined;
}

export function validReceiptLine(amount: number, participants: Participant[]) {
  if (!vnd.safeParse(amount).success || !participants.length) return false;
  const shares = readFixedShares(participants);
  return !shares || matchesFixedShares(amount, participants.map(({ personId }) => personId), shares);
}

export function allocateReceiptShares(amount: number, participants: Participant[]) {
  if (!validReceiptLine(amount, participants)) return [];
  const explicit = readFixedShares(participants);
  if (explicit) return explicit;
  const ids = participants.map(({ personId }) => personId).sort();
  const base = Math.floor(amount / ids.length);
  return ids.map((personId, index) => ({ personId, amount: base + (index < amount % ids.length ? 1 : 0) }));
}

type RequestedLine = { amount?: unknown; participantIds?: unknown; shares?: unknown };

function validFixedInput(amount: unknown, ids: string[], shares: unknown) {
  const parsed = fixedSharesSchema.safeParse(shares);
  return parsed.success && matchesFixedShares(amount, ids, parsed.data);
}

export function validRequestedShares(amount: unknown, ids: string[], shares: unknown, items: RequestedLine[]) {
  if (shares !== undefined) return !items.length && validFixedInput(amount, ids, shares);
  if (!items.some((item) => item?.shares !== undefined)) return true;
  return items.every((item) => item && vnd.safeParse(item.amount).success &&
    (item.shares === undefined || validFixedInput(item.amount,
      Array.isArray(item.participantIds) ? item.participantIds : ids, item.shares))) &&
    items.reduce((sum, item) => sum + Number(item.amount), 0) === amount;
}
