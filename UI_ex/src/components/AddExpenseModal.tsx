import React, { useState } from 'react';
import { ExpenseItem, Member, Receipt } from '../types';
import { formatVnd } from '../utils/ledger';

interface AddExpenseModalProps {
  isOpen: boolean;
  members: Member[];
  receipts: Receipt[];
  onAddExpense: (newExpense: ExpenseItem, newReceipt?: Receipt) => void;
  onClose: () => void;
}

const EXPENSE_ICONS = [
  { icon: 'restaurant', label: 'Ăn uống' },
  { icon: 'local_cafe', label: 'Cafe / Trà' },
  { icon: 'two_wheeler', label: 'Di chuyển' },
  { icon: 'cottage', label: 'Lưu trú' },
  { icon: 'confirmation_number', label: 'Vé tham quan' },
  { icon: 'shopping_bag', label: 'Mua sắm' },
];

export const AddExpenseModal: React.FC<AddExpenseModalProps> = ({
  isOpen,
  members,
  receipts,
  onAddExpense,
  onClose,
}) => {
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('300000');
  const [paidById, setPaidById] = useState('minhtri');
  const [selectedIcon, setSelectedIcon] = useState('restaurant');
  const [participantIds, setParticipantIds] = useState<string[]>(
    members.map((m) => m.id)
  );
  const [specialReason, setSpecialReason] = useState('');

  if (!isOpen) return null;

  const numericAmount = Math.max(0, parseInt(amountInput.replace(/\D/g, ''), 10) || 0);
  const perPerson =
    participantIds.length > 0
      ? Math.floor(numericAmount / participantIds.length)
      : 0;

  const toggleParticipant = (id: string) => {
    setParticipantIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || numericAmount <= 0 || participantIds.length === 0) {
      return;
    }

    const nextCodeNum = receipts.length + 1;
    const receiptCode = `HĐ #${nextCodeNum.toString().padStart(2, '0')}`;
    const receiptId = `rec-${Date.now()}`;
    const payer = members.find((m) => m.id === paidById);

    const baseShare = Math.floor(numericAmount / participantIds.length);
    const remainder = numericAmount - baseShare * participantIds.length;

    const splits = participantIds.map((mId, index) => ({
      memberId: mId,
      amount: baseShare + (index < remainder ? 1 : 0),
    }));

    const isSpecial = participantIds.length < members.length;

    const newReceipt: Receipt = {
      id: receiptId,
      code: receiptCode,
      title: `${receiptCode}: ${title.trim()}`,
      merchant: title.trim(),
      date: 'Vừa thêm',
      totalAmount: numericAmount,
      paidByText: `${payer?.name || 'Thành viên'} ứng trả`,
      imageAlt: `Chứng từ ${title.trim()}`,
      ocrConfidence: '100%',
      ocrLines: [
        {
          name: title.trim(),
          qty: `${participantIds.length} người`,
          amount: numericAmount,
        },
      ],
    };

    const newExpense: ExpenseItem = {
      id: `exp-${Date.now()}`,
      receiptId,
      receiptCode,
      title: title.trim(),
      subtitle: `Tổng: ${formatVnd(numericAmount)} • Chia ${participantIds.length} người`,
      icon: selectedIcon,
      totalAmount: numericAmount,
      paidBy: [{ memberId: paidById, amount: numericAmount }],
      splits,
      isSpecialSplit: isSpecial,
      specialTag: isSpecial ? 'Tách riêng' : undefined,
      specialReason:
        specialReason.trim() ||
        (isSpecial
          ? `Chỉ chia ${participantIds.length}/${members.length} thành viên tham gia`
          : undefined),
    };

    onAddExpense(newExpense, newReceipt);
    setTitle('');
    setAmountInput('300000');
    setSpecialReason('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Thêm khoản chi mới"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[22px]">
              add_card
            </span>
            <h3 className="font-headline-sm text-base font-bold text-on-surface">
              Thêm khoản chi & hóa đơn mới
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-surface-container-low text-on-surface flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1">
              Tên khoản chi / Dịch vụ
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Bánh căn Nhà Chung, Mua dâu tây..."
              className="w-full rounded-xl border border-slate-border px-3.5 py-2.5 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface-variant mb-1">
                Số tiền (VNĐ)
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-xl border border-slate-border px-3.5 py-2.5 text-sm font-data-mono-md font-bold text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface-variant mb-1">
                Người đã ứng tiền trả
              </label>
              <select
                value={paidById}
                onChange={(e) => setPaidById(e.target.value)}
                className="w-full rounded-xl border border-slate-border px-3.5 py-2.5 text-sm text-on-surface bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.isLeader ? '(Trưởng nhóm)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
              Danh mục biểu tượng
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {EXPENSE_ICONS.map((item) => (
                <button
                  key={item.icon}
                  type="button"
                  onClick={() => setSelectedIcon(item.icon)}
                  className={`p-2 rounded-xl border flex flex-col items-center gap-1 text-[11px] transition-colors cursor-pointer ${
                    selectedIcon === item.icon
                      ? 'border-primary bg-emerald-surface text-primary font-semibold'
                      : 'border-slate-border text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {item.icon}
                  </span>
                  <span className="truncate w-full text-center">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">
                Chia cho thành viên ({participantIds.length}/{members.length})
              </label>
              <span className="font-data-mono-md text-xs font-bold text-settled-teal">
                {formatVnd(perPerson)} / người
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {members.map((m) => {
                const checked = participantIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleParticipant(m.id)}
                    className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                      checked
                        ? 'border-primary bg-emerald-surface text-primary font-semibold'
                        : 'border-slate-border text-on-surface-variant bg-surface-container-low/40'
                    }`}
                  >
                    <span className="truncate">{m.name}</span>
                    <span className="material-symbols-outlined text-[16px]">
                      {checked ? 'check_box' : 'check_box_outline_blank'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {participantIds.length < members.length && (
            <div>
              <label className="block text-xs font-semibold text-clarification-amber mb-1">
                Ghi chú tách riêng (tùy chọn)
              </label>
              <input
                type="text"
                value={specialReason}
                onChange={(e) => setSpecialReason(e.target.value)}
                placeholder="Ví dụ: Chỉ chia cho các bạn có tham gia..."
                className="w-full rounded-xl border border-clarification-amber/40 bg-clarification-bg/40 px-3.5 py-2 text-xs text-on-surface focus:outline-none focus:ring-2 focus:ring-clarification-amber/30"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-surface-container-low text-on-surface-variant text-sm font-medium hover:bg-surface-container cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={!title.trim() || numericAmount <= 0 || participantIds.length === 0}
              className="px-5 py-2.5 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-emerald-deep disabled:opacity-50 transition-colors cursor-pointer"
            >
              Lưu & Cập nhật sổ cái
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
