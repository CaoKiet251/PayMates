export const vietQrBanks: readonly { name: string; code: string; bin: string }[];
export function findVietQrBank(bankName: string): (typeof vietQrBanks)[number] | undefined;
export function vietQrAccountNumber(account: string): string | null;
export function vietQrPayload(input: { bankName: string; bankAccount: string; amount: number; memo: string }): string | null;
export function vietQrMemo(activityId: string, memberId: string): string;
