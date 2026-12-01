import { ComputedMemberLedger, ExpenseItem, Member } from '../types';

export function formatNumberVnd(amount: number): string {
  const rounded = Math.round(amount);
  return rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatVnd(amount: number): string {
  return `${formatNumberVnd(amount)} ₫`;
}

export function formatSignedVnd(amount: number): string {
  if (amount > 0) return `+${formatNumberVnd(amount)} ₫`;
  if (amount < 0) return `-${formatNumberVnd(Math.abs(amount))} ₫`;
  return '0 ₫';
}

export function formatCompactK(amount: number): string {
  const k = amount / 1000;
  if (Number.isInteger(k)) return `${k}k`;
  return `${Math.floor(k * 10) / 10}k`;
}

export function computeMemberLedgers(
  members: Member[],
  expenses: ExpenseItem[]
): ComputedMemberLedger[] {
  return members.map((member) => {
    let totalAdvanced = 0;
    let totalShare = 0;
    const items: ComputedMemberLedger['items'] = [];

    for (const exp of expenses) {
      const advEntry = exp.paidBy.find((p) => p.memberId === member.id);
      const splitEntry = exp.splits.find((s) => s.memberId === member.id);
      const memberAdvanced = advEntry ? advEntry.amount : 0;
      const memberShare = splitEntry ? splitEntry.amount : 0;

      totalAdvanced += memberAdvanced;
      totalShare += memberShare;

      if (memberShare > 0) {
        items.push({
          expense: exp,
          memberShare,
          memberAdvanced,
        });
      }
    }

    const rawNet = totalAdvanced - totalShare;
    const amountToPay =
      member.isLeader || member.settled || rawNet >= 0 ? 0 : Math.abs(rawNet);

    return {
      member,
      totalAdvanced,
      totalShare,
      rawNet,
      amountToPay,
      items,
    };
  });
}

function tlv(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Generates an EMVCo / Napas 247 VietQR compliant payload string.
 */
export function buildVietQrPayload(
  bankBin: string,
  accountNumber: string,
  amount: number,
  note: string
): string {
  const cleanNote = note
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .slice(0, 50);

  const bankInfo = tlv('00', bankBin) + tlv('01', accountNumber);
  const napasAccount =
    tlv('00', 'A000000727') + tlv('01', bankInfo) + tlv('02', 'QRIBFTTA');

  const payloadWithoutCrc =
    tlv('00', '01') +
    tlv('01', amount > 0 ? '12' : '11') +
    tlv('38', napasAccount) +
    tlv('53', '704') +
    (amount > 0 ? tlv('54', Math.round(amount).toString()) : '') +
    tlv('58', 'VN') +
    (cleanNote ? tlv('62', tlv('08', cleanNote)) : '') +
    '6304';

  return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
}
