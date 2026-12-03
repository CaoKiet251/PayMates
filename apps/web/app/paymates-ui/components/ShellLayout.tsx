import React, { useEffect, useRef, useState } from 'react';
import { ScreenId } from '../types';

interface ShellLayoutProps {
  activeTab: 'activities' | 'groups';
  userName: string;
  breadcrumb?: React.ReactNode;
  onNavigate: (screen: ScreenId) => void;
  onOpenAgent: () => void;
  onLogout: () => void;
  onNotify: (msg: string, icon?: string) => void;
  children: React.ReactNode;
}

export const ShellLayout: React.FC<ShellLayoutProps> = ({ userName, breadcrumb, onNavigate, onOpenAgent, onLogout, children }) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const initials = userName.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'MT';

  useEffect(() => {
    const close = (event: MouseEvent) => { if (profileRef.current && !profileRef.current.contains(event.target as Node)) setProfileOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return <div className="min-h-screen bg-[#f8f9ff] text-[#0b1c30]">
    <header className="fixed left-0 right-0 top-0 z-40 h-16 border-b border-[#E2E8F0]/60 bg-white/95 px-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl md:px-8">
      <div className="mx-auto flex h-full w-full max-w-[1600px] items-center justify-between">
        <button type="button" onClick={() => onNavigate('overview')} className="flex items-center gap-2.5 text-left">
          <div className="h-10 w-10 overflow-hidden rounded-xl border border-[#b8e8dc] bg-[#F0FDF9] shadow-sm"><img src="/assets/agent/smile.jpg" alt="PayMates" className="h-full w-full object-cover" /></div>
          <div><div className="font-headline text-[20px] font-semibold leading-none tracking-tight text-[#00463b]">PayMates</div><div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.22em] text-[#64748b]">AI financial workspace</div></div>
        </button>
        <div className="flex min-w-0 items-center gap-4">
          {breadcrumb && <div className="hidden max-w-[45vw] truncate text-xs text-[#64748b] md:block">{breadcrumb}</div>}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onOpenAgent}
            className="hidden min-h-10 shrink-0 items-center gap-1 rounded-lg bg-[#e4f3ee] px-2.5 text-sm font-semibold text-[#00463b] hover:bg-[#d0e9df] md:flex"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">auto_awesome</span>
            Trợ lý AI
          </button>
          <div ref={profileRef} className="relative">
            <button type="button" onClick={() => setProfileOpen((value) => !value)} aria-expanded={profileOpen} className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-[#F0FDF9]">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00463b] text-xs font-bold text-white">{initials}</div>
              <div className="hidden text-left sm:block"><div className="max-w-40 truncate text-[13px] font-semibold leading-tight text-[#0b1c30]">{userName}</div><div className="text-[10px] text-[#64748b]">Workspace owner</div></div>
              <span className="material-symbols-outlined text-[18px] text-[#64748b]">expand_more</span>
            </button>
            {profileOpen && <div className="absolute right-0 top-12 w-56 rounded-2xl border border-[#E2E8F0] bg-white p-2 shadow-xl"><div className="border-b border-[#E2E8F0] px-3 py-2"><p className="truncate text-sm font-semibold text-[#0b1c30]">{userName}</p><p className="text-xs text-[#64748b]">PayMates workspace</p></div><button type="button" onClick={() => { setProfileOpen(false); onLogout(); }} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#ba1a1a] hover:bg-[#FFF1F2]"><span className="material-symbols-outlined text-[18px]">logout</span>Đăng xuất</button></div>}
          </div>
        </div>
      </div>
    </header>
    <main className="min-h-screen w-full bg-[#f8f9ff] pt-16 pb-[calc(11.5rem+env(safe-area-inset-bottom))]">{children}</main>
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpenAgent}
      className="fixed right-[calc(1rem+env(safe-area-inset-right))] bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 rounded-2xl text-sm font-semibold text-[#00463b] transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00463b] md:right-auto md:left-1/2 md:-translate-x-1/2"
    >
      <img src="/assets/agent/smile.jpg" alt="" className="size-24 rounded-full bg-[#00463b] object-cover shadow-lg ring-2 ring-[#8bdcca] md:size-28" />
      <span>Trợ lý PayMates</span>
    </button>
  </div>;
};
