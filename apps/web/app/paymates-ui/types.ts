export type ScreenId =
  | 'auth'
  | 'overview'
  | 'activity-detail'
  | 'invoice-detail'
  | 'groups'
  | 'public-view';

export type ActivityStatus = 'clarification' | 'settlement' | 'active' | 'completed';

export interface MemberSettlement {
  id: string;
  name: string;
  initials: string;
  phone: string;
  role?: 'organizer' | 'member';
  active?: boolean;
  advancePaid: number;
  shouldPay: number;
  netBalance: number; // positive = receives money, negative = owes money
  amountDue?: number;
  amountPaid?: number;
  paidStatus: 'organizer' | 'paid' | 'unpaid' | 'settled';
  paidDate?: string;
  note?: string;
}

export type ReceiptShare = { personId: string; amount: number };

export interface InvoiceItem {
  id: string;
  name: string;
  subtitle?: string;
  amount: number;
  hasAlcohol?: boolean;
  participantIds: string[];
  shares?: ReceiptShare[];
  icon?: string;
}

export interface Invoice {
  id: string;
  code: string;
  title: string;
  merchantName?: string;
  merchantAddress?: string;
  timestamp?: string;
  amount: number;
  imageUrl?: string;
  hasImage?: boolean;
  payerId: string;
  payerName: string;
  participantIds: string[];
  shares?: ReceiptShare[];
  perPersonNote?: string;
  status: 'approved' | 'clarification';
  icon: string;
  items: InvoiceItem[];
}

export interface Activity {
  id: string;
  title: string;
  groupName: string;
  dateRange: string;
  organizerName: string;
  organizerPhone: string;
  bankName: string;
  bankAccount: string;
  bankHolder: string;
  shareSlug: string;
  status: ActivityStatus;
  icon: string;
  totalCost: number;
  advancePaid: number;
  needToRecover: number;
  collectedAmount: number;
  settledCount: number;
  totalMembers: number;
  progressPercent: number;
  aiNoticeTitle?: string;
  aiNoticeDesc?: string;
  canSendZaloReminders?: boolean;
  canManagePaymentAccount?: boolean;
  paymentReady?: boolean;
  canEditReceipts?: boolean;
  members: MemberSettlement[];
  invoices: Invoice[];
}

export interface SavedGroup {
  id: string;
  name: string;
  description: string;
  emoji: string;
  isDefault?: boolean;
  memberCount: number;
  memberNames: string[];
}

export type IdentityDebtStatus = 'settled' | 'debt' | 'pending';

export interface SavedIdentity {
  id: string;
  code: string;
  name: string;
  initials: string;
  phone: string;
  alias?: string;
  bank: string;
  accountNumber: string;
  accountHolder: string;
  status: IdentityDebtStatus;
  debtAmount?: number;
}

export interface ToastNotification {
  id: number;
  message: string;
  icon?: string;
  variant?: 'default' | 'success' | 'error';
}
