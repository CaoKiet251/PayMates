import React, { useEffect, useRef, useState } from 'react';
import type { Activity } from '../types';
import { findVietQrBank, vietQrAccountNumber, vietQrBanks } from '../vietqr';

export type PaymentAccount = Pick<Activity, 'bankName' | 'bankAccount' | 'bankHolder'>;

export function PaymentAccountDialog({ account, onSave, onClose }: {
  account: PaymentAccount;
  onSave: (account: PaymentAccount) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [bankBin, setBankBin] = useState<string>(findVietQrBank(account.bankName)?.bin ?? '');
  const [bankAccount, setBankAccount] = useState(account.bankAccount);
  const [bankHolder, setBankHolder] = useState(account.bankHolder);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { dialog.current?.showModal(); }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const bank = findVietQrBank(bankBin);
    const number = vietQrAccountNumber(bankAccount);
    if (!bank || !number || !bankHolder.trim()) {
      setError('Chọn ngân hàng và nhập đúng số tài khoản cùng tên chủ tài khoản.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({ bankName: bank.name, bankAccount: number, bankHolder: bankHolder.trim() });
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không lưu được tài khoản.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      aria-labelledby="payment-account-title" className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl bg-white p-5 shadow-xl backdrop:bg-slate-900/50">
      <h3 id="payment-account-title" className="font-headline text-lg font-bold text-[#00463b]">Tài khoản nhận chuyển khoản</h3>
      <p className="mt-1 text-sm text-[#545f73]">Tài khoản này nhận tiền quyết toán của hoạt động và hiển thị trên trang chia sẻ.</p>
      <form onSubmit={save} className="mt-4 flex flex-col gap-3 text-sm text-[#0b1c30]">
        <label className="grid gap-1 font-semibold">Ngân hàng
          <select className="rounded-lg border p-2" value={bankBin} onChange={(event) => setBankBin(event.target.value)} required>
            <option value="">Chọn ngân hàng</option>
            {vietQrBanks.map((bank) => <option key={bank.bin} value={bank.bin}>{bank.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 font-semibold">Số tài khoản
          <input className="rounded-lg border p-2" value={bankAccount} onChange={(event) => setBankAccount(event.target.value)} maxLength={32} required />
        </label>
        <label className="grid gap-1 font-semibold">Tên chủ tài khoản
          <input className="rounded-lg border p-2" value={bankHolder} onChange={(event) => setBankHolder(event.target.value)} maxLength={160} required />
        </label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border px-4 py-2 font-semibold">Hủy</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-[#00463b] px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu tài khoản'}</button>
        </div>
      </form>
    </dialog>
  );
}
