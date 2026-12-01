import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddExpenseModal } from './components/AddExpenseModal';
import { AuthModal } from './components/AuthModal';
import { BankAppModal } from './components/BankAppModal';
import { BreakdownPanel } from './components/BreakdownPanel';
import { MemberSelector } from './components/MemberSelector';
import { ReceiptInspectorModal } from './components/ReceiptInspectorModal';
import { TransparencyLeaderboard } from './components/TransparencyLeaderboard';
import { VietQrCard } from './components/VietQrCard';
import {
  INITIAL_EXPENSES,
  INITIAL_MEMBERS,
  INITIAL_RECEIPTS,
  INITIAL_TRIP,
} from './data/dalatTrip';
import { ExpenseItem, Member, Receipt } from './types';
import { computeMemberLedgers, formatVnd } from './utils/ledger';

const STORAGE_KEY = 'paymates_emerald_ledger_v1';

interface PersistedState {
  members: Member[];
  expenses: ExpenseItem[];
  receipts: Receipt[];
  selectedMemberId: string;
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (
        Array.isArray(parsed.members) &&
        Array.isArray(parsed.expenses) &&
        Array.isArray(parsed.receipts)
      ) {
        return {
          members: parsed.members,
          expenses: parsed.expenses,
          receipts: parsed.receipts,
          selectedMemberId: parsed.selectedMemberId || 'lebinh',
        };
      }
    }
  } catch {
    // Fallback to initial trip data
  }
  return {
    members: INITIAL_MEMBERS,
    expenses: INITIAL_EXPENSES,
    receipts: INITIAL_RECEIPTS,
    selectedMemberId: 'lebinh',
  };
}

export default function App() {
  const initialState = useMemo(() => loadInitialState(), []);

  const [members, setMembers] = useState<Member[]>(initialState.members);
  const [expenses, setExpenses] = useState<ExpenseItem[]>(
    initialState.expenses
  );
  const [receipts, setReceipts] = useState<Receipt[]>(initialState.receipts);
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    initialState.selectedMemberId
  );

  const [currentUser, setCurrentUser] = useState<Member | null>(null);
  const [activeReceiptModal, setActiveReceiptModal] = useState<Receipt | null>(
    null
  );
  const [isBankModalOpen, setIsBankModalOpen] = useState(false);
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ members, expenses, receipts, selectedMemberId })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [members, expenses, receipts, selectedMemberId]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

  const handleCopy = useCallback(
    (text: string, successMsg: string) => {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard
          .writeText(text)
          .then(() => showToast(successMsg))
          .catch(() => {
            const input = document.createElement('textarea');
            input.value = text;
            document.body.appendChild(input);
            input.select();
            document.execCommand('copy');
            document.body.removeChild(input);
            showToast(successMsg);
          });
      } else {
        const input = document.createElement('textarea');
        input.value = text;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        showToast(successMsg);
      }
    },
    [showToast]
  );

  const ledgers = useMemo(
    () => computeMemberLedgers(members, expenses),
    [members, expenses]
  );

  const activeLedger = useMemo(
    () =>
      ledgers.find((l) => l.member.id === selectedMemberId) || ledgers[0],
    [ledgers, selectedMemberId]
  );

  const totalTripCost = useMemo(
    () => expenses.reduce((sum, item) => sum + item.totalAmount, 0),
    [expenses]
  );

  const settledCount = useMemo(
    () =>
      ledgers.filter(
        (l) => l.member.isLeader || l.member.settled || l.rawNet >= 0
      ).length,
    [ledgers]
  );

  const progressPercentage =
    members.length > 0 ? Math.round((settledCount / members.length) * 100) : 0;

  const handleSelectMember = (id: string) => {
    setSelectedMemberId(id);
    const member = members.find((m) => m.id === id);
    if (member) {
      showToast(`Đang xem chi tiết của: ${member.name}`);
    }
  };

  const handleToggleSettled = (memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    if (!target || target.isLeader) return;

    const now = new Date();
    const todayStr = `${now.getDate().toString().padStart(2, '0')}/${(
      now.getMonth() + 1
    )
      .toString()
      .padStart(2, '0')}`;

    const nextSettled = !target.settled;
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? {
              ...m,
              settled: nextSettled,
              settledDate: nextSettled ? todayStr : undefined,
            }
          : m
      )
    );

    showToast(
      nextSettled
        ? `Đã xác nhận ${target.name} chuyển khoản hoàn tất`
        : `Đã chuyển ${target.name} về trạng thái chưa thanh toán`
    );
  };

  const handleAddExpense = (newExpense: ExpenseItem, newReceipt?: Receipt) => {
    setExpenses((prev) => [...prev, newExpense]);
    if (newReceipt) {
      setReceipts((prev) => [...prev, newReceipt]);
    }
    // Any member who now owes money and wasn't the payer should reflect updated owed amount if newly added
    const payerIds = new Set(newExpense.paidBy.map((p) => p.memberId));
    setMembers((prev) =>
      prev.map((m) => {
        const hasSplit = newExpense.splits.some((s) => s.memberId === m.id);
        if (hasSplit && !payerIds.has(m.id) && !m.isLeader) {
          return { ...m, settled: false, settledDate: undefined };
        }
        return m;
      })
    );
    showToast(`Đã thêm "${newExpense.title}" (${formatVnd(newExpense.totalAmount)})`);
  };

  const handleInspectExpense = (expense: ExpenseItem) => {
    const matchedReceipt =
      receipts.find((r) => r.id === expense.receiptId) || receipts[0] || null;
    if (matchedReceipt) {
      setActiveReceiptModal(matchedReceipt);
    }
  };

  const handleShareLink = () => {
    const publicLink = new URL(`/p/${INITIAL_TRIP.id}`, window.location.origin).toString();
    handleCopy(publicLink, 'Đã sao chép liên kết sổ cái công khai');
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-surface">
      {/* FIXED TOP HEADER */}
      <header className="fixed top-0 left-0 right-0 z-40 h-14 md:h-16 bg-surface-container-lowest/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-full max-w-7xl mx-auto px-3 md:px-6 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-lg bg-primary-container flex items-center justify-center text-on-primary shadow-sm">
              <span className="material-symbols-outlined text-[19px] md:text-[22px]">
                account_balance_wallet
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-headline-sm text-[16px] md:text-xl tracking-tight text-primary font-bold leading-none">
                PayMates
              </span>
              <span className="font-label-caps text-[9px] md:text-[10px] text-on-surface-variant uppercase tracking-wider mt-0.5">
                Emerald Ledger
              </span>
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 md:px-3.5 md:py-2 rounded-lg bg-primary text-on-primary font-title-md text-xs font-semibold hover:bg-emerald-deep active:scale-95 transition-all shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px] md:text-[18px]">
                {currentUser ? 'verified_user' : 'login'}
              </span>
              {currentUser ? (
                <span>{currentUser.name}</span>
              ) : (
                <>
                  <span className="inline sm:hidden">Đăng nhập</span>
                  <span className="hidden sm:inline">Đăng nhập/Đăng ký</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="w-full pt-14 md:pt-16 bg-background flex-1">
        <div className="relative w-full overflow-hidden bg-gradient-to-b from-primary/10 via-background to-background py-4 md:py-8 px-3 sm:px-4 md:px-8">
          <div className="max-w-7xl mx-auto flex flex-col gap-4 md:gap-6">
            {/* TOP STATUS & TRIP SUMMARY HERO CARD */}
            <div className="relative bg-surface-container-lowest rounded-xl shadow-md p-4 md:p-6 lg:p-8 overflow-hidden">
              <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-primary-fixed/30 blur-3xl pointer-events-none" />
              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 md:gap-6">
                <div className="flex flex-col gap-1 max-w-2xl">
                  <h1 className="font-headline-lg text-xl md:text-2xl lg:text-[32px] lg:leading-[40px] font-bold text-primary tracking-tight">
                    {INITIAL_TRIP.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-y-1.5 gap-x-4 text-on-surface-variant font-body-sm text-xs md:text-sm mt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-settled-teal text-[18px] shrink-0">
                        verified
                      </span>
                      <span>
                        Trưởng nhóm:{' '}
                        <strong className="text-on-surface font-title-md font-semibold">
                          Minh Trí
                        </strong>{' '}
                        ({INITIAL_TRIP.bank.leaderPhone})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Trip aggregate stats */}
                <div className="grid grid-cols-2 gap-3 md:gap-5 bg-surface-container-low p-3.5 md:p-4 rounded-xl shrink-0">
                  <div className="flex flex-col">
                    <span className="font-label-caps text-[10px] md:text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold">
                      Tổng chi phí
                    </span>
                    <span className="font-data-mono-lg text-[17px] md:text-xl text-primary font-bold mt-0.5">
                      {formatVnd(totalTripCost)}
                    </span>
                  </div>
                  <div className="flex flex-col min-w-[120px]">
                    <span className="font-label-caps text-[10px] md:text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold">
                      Tiến độ thu nợ
                    </span>
                    <span className="font-data-mono-lg text-[17px] md:text-xl text-settled-teal font-bold mt-0.5">
                      {settledCount} / {members.length} bạn
                    </span>
                    <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden mt-1.5">
                      <div
                        className="bg-settled-teal h-full rounded-full transition-all duration-300"
                        style={{ width: `${progressPercentage}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* MEMBER IDENTITY SELECTOR */}
            <MemberSelector
              ledgers={ledgers}
              selectedMemberId={activeLedger.member.id}
              onSelectMember={handleSelectMember}
            />

            {/* 2-COLUMN MAIN ACTION AREA */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6 items-start">
              {/* LEFT COLUMN: 1-TOUCH VIETQR AUTO PAYMENT CARD */}
              <div className="w-full lg:col-span-5 flex flex-col gap-4">
                <VietQrCard
                  ledger={activeLedger}
                  bank={INITIAL_TRIP.bank}
                  onCopy={handleCopy}
                  onToggleSettled={handleToggleSettled}
                  onOpenBankSheet={() => setIsBankModalOpen(true)}
                />
              </div>

              {/* RIGHT COLUMN: ITEM-LEVEL BREAKDOWN & RECEIPTS */}
              <div className="w-full lg:col-span-7 flex flex-col gap-4">
                <BreakdownPanel
                  ledger={activeLedger}
                  receipts={receipts}
                  onSelectReceipt={(rec) => setActiveReceiptModal(rec)}
                  onViewAllReceipts={() =>
                    setActiveReceiptModal(receipts[0] || null)
                  }
                  onInspectExpense={handleInspectExpense}
                />
              </div>
            </div>

            {/* PUBLIC TRANSPARENCY LEADERBOARD */}
            <TransparencyLeaderboard
              ledgers={ledgers}
              selectedMemberId={activeLedger.member.id}
              onSelectMember={handleSelectMember}
            />
          </div>
        </div>
      </main>

      {/* MODALS */}
      <ReceiptInspectorModal
        receipts={receipts}
        expenses={expenses}
        members={members}
        activeReceipt={activeReceiptModal}
        onSelectReceipt={(rec) => setActiveReceiptModal(rec)}
        onClose={() => setActiveReceiptModal(null)}
      />

      <BankAppModal
        isOpen={isBankModalOpen}
        ledger={activeLedger}
        bank={INITIAL_TRIP.bank}
        onCopy={handleCopy}
        onConfirmPaid={(memberId) => handleToggleSettled(memberId)}
        onClose={() => setIsBankModalOpen(false)}
      />

      <AddExpenseModal
        isOpen={isAddExpenseOpen}
        members={members}
        receipts={receipts}
        onAddExpense={handleAddExpense}
        onClose={() => setIsAddExpenseOpen(false)}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        members={members}
        currentUser={currentUser}
        onLogin={(member) => {
          setCurrentUser(member);
          setSelectedMemberId(member.id);
          showToast(`Đã đăng nhập với tài khoản ${member.name}`);
        }}
        onLogout={() => {
          setCurrentUser(null);
          showToast('Đã đăng xuất');
        }}
        onClose={() => setIsAuthModalOpen(false)}
      />

      {/* TOAST ALERT */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 bg-primary text-on-primary px-4 py-2.5 rounded-xl shadow-lg font-body-sm text-sm transition-all duration-200"
        >
          <span className="material-symbols-outlined text-[18px]">info</span>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
