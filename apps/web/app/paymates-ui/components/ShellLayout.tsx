import React, { useState } from 'react';
import { ScreenId } from '../types';

interface ShellLayoutProps {
  activeTab: 'activities' | 'groups';
  userName: string;
  breadcrumb?: React.ReactNode;
  onNavigate: (screen: ScreenId) => void;
  onLogout: () => void;
  onNotify: (msg: string, icon?: string) => void;
  children: React.ReactNode;
}

export const ShellLayout: React.FC<ShellLayoutProps> = ({
  activeTab,
  userName,
  breadcrumb,
  onNavigate,
  onLogout,
  onNotify,
  children,
}) => {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const initials = userName
    .trim()
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'MT';

  return (
    <div className="min-h-screen bg-[#f8f9ff] text-[#0b1c30]">
      {/* Desktop Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-72 bg-white z-50 hidden lg:flex flex-col justify-between shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-r border-[#E2E8F0]/60">
        <div className="flex flex-col">
          <div className="h-16 px-6 flex items-center justify-between bg-white border-b border-[#E2E8F0]/40">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="flex items-center gap-2 text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-[#00463b] flex items-center justify-center text-white shadow-sm">
                <span className="material-symbols-outlined text-[22px]">account_balance_wallet</span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-[20px] font-semibold text-[#00463b] leading-none tracking-tight">
                  PayMates
                </span>
                <span className="font-mono-num text-[10px] text-[#545f73] mt-1 uppercase tracking-widest font-semibold">
                  Emerald Ledger
                </span>
              </div>
            </button>
          </div>

          <nav className="flex flex-col gap-1.5 px-4 py-4">
            <a
              data-path="danh-sach-hoat-dong"
              href="#danh-sach-hoat-dong"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('overview');
              }}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[14px] transition-colors whitespace-nowrap ${
                activeTab === 'activities'
                  ? 'bg-[#00463b] text-white font-semibold shadow-sm'
                  : 'text-[#3f4946] hover:bg-[#e5eeff] hover:text-[#0b1c30]'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">view_timeline</span>
              <span>Danh sách hoạt động</span>
            </a>

            <a
              data-path="nhom-va-danh-tinh"
              href="#nhom-va-danh-tinh"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('groups');
              }}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[14px] transition-colors whitespace-nowrap ${
                activeTab === 'groups'
                  ? 'bg-[#00463b] text-white font-semibold shadow-sm'
                  : 'text-[#3f4946] hover:bg-[#e5eeff] hover:text-[#0b1c30]'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">group</span>
              <span>Nhóm &amp; Danh tính đã lưu</span>
            </a>
          </nav>
        </div>

        <div className="p-4 border-t border-[#E2E8F0]/60">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] text-[#545f73] hover:bg-[#FFF1F2] hover:text-[#E11D48] transition-colors font-medium cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            <span>Đăng xuất tài khoản</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Backdrop */}
      {mobileDrawerOpen && (
        <div
          id="mobile-drawer-backdrop"
          className="fixed inset-0 z-[70] bg-[#213145]/40 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        />
      )}

      {/* Mobile Sidebar Drawer */}
      <aside
        id="mobile-sidebar-drawer"
        className={`fixed left-0 top-0 h-full w-72 max-w-[85vw] bg-white z-[75] shadow-2xl transition-transform duration-300 ease-in-out lg:hidden flex flex-col justify-between overflow-y-auto ${
          mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col">
          <div className="h-16 px-4 flex items-center justify-between border-b border-[#e5eeff]">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-[#00463b] flex items-center justify-center text-white shadow-sm">
                <span className="material-symbols-outlined text-[22px]">account_balance_wallet</span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-[18px] font-semibold text-[#00463b] leading-none tracking-tight">
                  PayMates
                </span>
                <span className="font-mono-num text-[10px] text-[#545f73] mt-0.5 uppercase tracking-widest">
                  Emerald Ledger
                </span>
              </div>
            </div>
            <button
              aria-label="Đóng menu"
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="w-11 h-11 rounded-lg hover:bg-[#e5eeff] flex items-center justify-center text-[#545f73] transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[24px]">close</span>
            </button>
          </div>
          <nav className="flex flex-col gap-1.5 p-4">
            <a
              data-path="danh-sach-hoat-dong"
              href="#danh-sach-hoat-dong"
              onClick={(e) => {
                e.preventDefault();
                setMobileDrawerOpen(false);
                onNavigate('overview');
              }}
              className={`flex items-center gap-2.5 px-4 py-3 min-h-[48px] rounded-xl text-[14px] transition-colors ${
                activeTab === 'activities'
                  ? 'bg-[#00463b] text-white font-semibold shadow-sm'
                  : 'text-[#3f4946] hover:bg-[#e5eeff]'
              }`}
            >
              <span className="material-symbols-outlined text-[22px]">view_timeline</span>
              <span>Danh sách hoạt động</span>
            </a>
            <a
              data-path="nhom-va-danh-tinh"
              href="#nhom-va-danh-tinh"
              onClick={(e) => {
                e.preventDefault();
                setMobileDrawerOpen(false);
                onNavigate('groups');
              }}
              className={`flex items-center gap-2.5 px-4 py-3 min-h-[48px] rounded-xl text-[14px] transition-colors ${
                activeTab === 'groups'
                  ? 'bg-[#00463b] text-white font-semibold shadow-sm'
                  : 'text-[#3f4946] hover:bg-[#e5eeff]'
              }`}
            >
              <span className="material-symbols-outlined text-[22px]">group</span>
              <span>Nhóm &amp; Danh tính đã lưu</span>
            </a>
          </nav>
        </div>

        <div className="p-4 border-t border-[#E2E8F0]/60">
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              onLogout();
            }}
            className="w-full flex items-center gap-2.5 px-4 py-3 rounded-xl text-[14px] text-[#E11D48] bg-[#FFF1F2] font-semibold cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">logout</span>
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="pl-0 lg:pl-72 transition-all">
        <header className="fixed top-0 left-0 lg:left-72 right-0 h-16 bg-white/90 backdrop-blur-xl z-40 shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-[#E2E8F0]/50 px-4 md:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              aria-label="Mở menu điều hướng"
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden w-10 h-10 rounded-lg hover:bg-[#e5eeff] flex items-center justify-center text-[#0b1c30] transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[24px]">menu</span>
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <div className="w-8 h-8 rounded-lg bg-[#00463b] flex items-center justify-center text-white shadow-xs">
                <span className="material-symbols-outlined text-[18px]">account_balance_wallet</span>
              </div>
              <span className="font-headline text-[18px] font-semibold text-[#00463b] leading-none tracking-tight">
                PayMates
              </span>
            </div>
            {breadcrumb && <div className="hidden lg:flex items-center gap-2 text-xs text-[#545f73]">{breadcrumb}</div>}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNotify(`Hồ sơ: ${userName} (Trưởng nhóm phụ trách)`)}
              className="flex items-center gap-2 py-1 px-2 rounded-lg hover:bg-[#e5eeff] transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-[#00463b] flex items-center justify-center text-white text-xs font-bold shrink-0">
                {initials}
              </div>
              <div className="hidden sm:flex flex-col text-left">
                <span className="font-semibold text-[13px] text-[#0b1c30] leading-tight">
                  {userName}
                </span>
                <span className="font-mono-num text-[10px] text-[#545f73]">Trưởng nhóm</span>
              </div>
            </button>
          </div>
        </header>

        <main className="w-full pt-16 bg-[#f8f9ff] min-h-screen">{children}</main>
      </div>
    </div>
  );
};
