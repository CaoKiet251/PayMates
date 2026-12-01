export interface Member {
  id: string;
  name: string;
  initials: string;
  isLeader?: boolean;
  settled: boolean;
  settledDate?: string;
  transferNote: string;
  avatarVariant: 'leader' | 'urgent' | 'default' | 'settled';
}

export interface ExpenseSplit {
  memberId: string;
  amount: number;
  note?: string;
}

export interface ExpenseItem {
  id: string;
  receiptId: string;
  receiptCode: string;
  title: string;
  subtitle: string;
  icon: string;
  totalAmount: number;
  paidBy: { memberId: string; amount: number }[];
  splits: ExpenseSplit[];
  isSpecialSplit?: boolean;
  specialTag?: string;
  specialReason?: string;
}

export interface Receipt {
  id: string;
  code: string;
  title: string;
  merchant: string;
  date: string;
  totalAmount: number;
  paidByText: string;
  imageUrl?: string;
  imageAlt: string;
  ocrConfidence: string;
  ocrLines: { name: string; qty: string; amount: number }[];
}

export interface BankAccountInfo {
  bankName: string;
  bankShortCode: string;
  bankBin: string;
  networkLabel: string;
  accountHolder: string;
  accountNumber: string;
  leaderPhone: string;
}

export interface TripInfo {
  id: string;
  title: string;
  dateRange: string;
  durationLabel: string;
  leaderId: string;
  bank: BankAccountInfo;
}

export interface ComputedMemberLedger {
  member: Member;
  totalAdvanced: number;
  totalShare: number;
  /** Positive means owed back to member; negative means member owes the pool */
  rawNet: number;
  /** Remaining amount to pay right now (0 if settled or leader/creditor) */
  amountToPay: number;
  items: {
    expense: ExpenseItem;
    memberShare: number;
    memberAdvanced: number;
  }[];
}
