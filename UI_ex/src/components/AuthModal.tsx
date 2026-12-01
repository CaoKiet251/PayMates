import React, { useState } from 'react';
import { Member } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  members: Member[];
  currentUser: Member | null;
  onLogin: (member: Member) => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  members,
  currentUser,
  onLogin,
  onLogout,
  onClose,
}) => {
  const [phoneOrEmail, setPhoneOrEmail] = useState('0903 123 456');

  if (!isOpen) return null;

  const handleQuickDemoLogin = (member: Member) => {
    onLogin(member);
    onClose();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const leader = members.find((m) => m.isLeader) || members[0];
    if (leader) {
      onLogin(leader);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Đăng nhập PayMates"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary-container text-on-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">
                account_balance_wallet
              </span>
            </div>
            <h3 className="font-headline-sm text-base font-bold text-on-surface">
              {currentUser ? 'Tài khoản PayMates' : 'Đăng nhập / Đăng ký PayMates'}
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

        <div className="p-5 flex flex-col gap-4">
          {currentUser ? (
            <div className="flex flex-col gap-4">
              <div className="bg-emerald-surface rounded-xl p-4 flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-primary-container text-on-primary font-bold flex items-center justify-center">
                  {currentUser.initials}
                </div>
                <div>
                  <p className="font-title-md text-base font-bold text-on-surface">
                    {currentUser.name}
                  </p>
                  <p className="text-xs text-settled-teal font-medium">
                    {currentUser.isLeader
                      ? 'Trưởng nhóm · Quyền thêm hóa đơn & duyệt thu nợ'
                      : 'Thành viên chuyến Đà Lạt 3N2Đ'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-debt-coral-bg text-debt-coral font-semibold text-sm hover:bg-debt-coral hover:text-white transition-colors cursor-pointer"
              >
                Đăng xuất khỏi phiên hiện tại
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleFormSubmit} className="flex flex-col gap-3">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1">
                    Số điện thoại hoặc Email
                  </label>
                  <input
                    type="text"
                    value={phoneOrEmail}
                    onChange={(e) => setPhoneOrEmail(e.target.value)}
                    placeholder="0903 123 456"
                    className="w-full rounded-xl border border-slate-border px-3.5 py-2.5 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-emerald-deep transition-colors cursor-pointer"
                >
                  Tiếp tục với vai trò Trưởng nhóm
                </button>
              </form>

              <div className="border-t border-slate-border pt-3">
                <p className="text-xs font-semibold text-on-surface-variant mb-2">
                  Hoặc chọn nhanh thành viên để trải nghiệm:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {members.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleQuickDemoLogin(m)}
                      className="p-2 rounded-xl border border-slate-border hover:bg-emerald-surface/60 hover:border-primary/40 flex items-center gap-2 text-left transition-colors cursor-pointer"
                    >
                      <span className="w-7 h-7 rounded-full bg-surface-container text-primary font-bold text-[11px] flex items-center justify-center shrink-0">
                        {m.initials}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-on-surface truncate">
                          {m.name}
                        </p>
                        <p className="text-[10px] text-on-surface-variant truncate">
                          {m.isLeader ? 'Trưởng nhóm' : 'Thành viên'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
