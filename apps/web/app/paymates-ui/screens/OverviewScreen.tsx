import React, { useState } from 'react';
import { Activity, ActivityStatus, ScreenId } from '../types';
import { formatVnd } from '../data/seedData';
import { ShellLayout } from '../components/ShellLayout';
import { activityShareUrl } from '../share-link';

interface OverviewScreenProps {
  userName: string;
  activities: Activity[];
  onNavigate: (screen: ScreenId) => void;
  onLogout: () => void;
  onOpenActivityDetail: (activityId: string) => void;
  onOpenAiCreate: (initialPrompt?: string) => void;
  onOpenVietQr: (amountText: string, payerLabel: string, memo?: string) => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

type FilterTab = 'all' | ActivityStatus;

const VOICE_SAMPLES = [
  'Tạo chuyến đi Vũng Tàu 2N1Đ gồm 4 người: Minh Trí, Lê Bình, Đỗ Mai, Trần Hoàng. Minh Trí ứng trước tiền phòng 3.200.000₫, chia đều cho cả 4 bạn.',
  'Hôm qua ăn lẩu Haidilao 2.400.000₫ chia 5 người, Minh Trí ứng trước toàn bộ.',
  'Tiền cà phê sáng nay 185.000₫ Minh Trí trả, chia 3 người gồm Trí, Bình, Mai.',
];

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  userName,
  activities,
  onNavigate,
  onLogout,
  onOpenActivityDetail,
  onOpenAiCreate,
  onOpenVietQr,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [drawerActivityId, setDrawerActivityId] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState(VOICE_SAMPLES[0]);

  const counts = {
    all: activities.length,
    active: activities.filter((a) => a.status === 'active').length,
    settlement: activities.filter((a) => a.status === 'settlement').length,
    clarification: activities.filter((a) => a.status === 'clarification').length,
    completed: activities.filter((a) => a.status === 'completed').length,
  };

  const filteredActivities = activities.filter((act) => {
    const matchesTab = filterTab === 'all' || act.status === filterTab;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      act.title.toLowerCase().includes(q) ||
      act.groupName.toLowerCase().includes(q) ||
      act.members.some((m) => m.name.toLowerCase().includes(q));
    return matchesTab && matchesSearch;
  });

  const drawerActivity = activities.find((a) => a.id === drawerActivityId) || null;

  const getStatusBadge = (status: ActivityStatus) => {
    switch (status) {
      case 'clarification':
        return (
          <span className="px-2.5 py-1 rounded-md bg-[#FFFBEB] text-[#B45309] font-mono-num text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
            <span className="material-symbols-outlined text-[13px]">warning</span>
            Cần làm rõ
          </span>
        );
      case 'settlement':
        return (
          <span className="px-2.5 py-1 rounded-md bg-[#d5e0f8] text-[#586377] font-mono-num text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
            <span className="material-symbols-outlined text-[13px]">pending_actions</span>
            Chờ quyết toán
          </span>
        );
      case 'active':
        return (
          <span className="px-2.5 py-1 rounded-md bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" />
            Đang diễn ra
          </span>
        );
      case 'completed':
        return (
          <span className="px-2.5 py-1 rounded-md bg-[#e5eeff] text-[#545f73] font-mono-num text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
            <span className="material-symbols-outlined text-[13px]">check_circle</span>
            Đã hoàn tất
          </span>
        );
    }
  };

  const getIconContainerStyle = (status: ActivityStatus) => {
    switch (status) {
      case 'clarification':
        return 'bg-[#FFFBEB] text-[#B45309]';
      case 'settlement':
        return 'bg-[#d5e0f8] text-[#586377]';
      case 'active':
        return 'bg-[#F0FDF9] text-[#059669]';
      case 'completed':
        return 'bg-[#e5eeff] text-[#545f73]';
    }
  };

  return (
    <ShellLayout
      activeTab="activities"
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      onNotify={(msg) => onNotify(msg)}
    >
      <div className="px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5 max-w-[1440px] mx-auto w-full">
        {/* Welcome Hero Section */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-6 rounded-xl bg-gradient-to-br from-white via-[#F0FDF9] to-[#eff4ff] shadow-sm relative overflow-hidden border border-[#E2E8F0]/60">
          <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-[#00463b]/5 pointer-events-none blur-2xl" />
          <div className="flex flex-col gap-1 z-10 max-w-3xl">
            <h1 className="font-headline text-[22px] sm:text-[30px] text-[#0F172A] font-bold tracking-tight">
              Chào mừng trở lại, {userName}! 👋
            </h1>    
          </div>
          <div className="flex items-center z-10 w-full sm:w-auto">
            <button
              id="btn-create-activity-ai"
              type="button"
              aria-haspopup="dialog"
              onClick={() => onOpenAiCreate()}
              className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#00463b] hover:bg-[#083E36] text-white font-semibold text-[14px] shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
              <span>Tạo hoạt động mới với AI</span>
            </button>
          </div>
        </section>

        {/* Search & Filter Tabs */}
        <section className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3 sm:p-4 rounded-xl shadow-sm border border-[#E2E8F0]/50">
          <div className="relative flex-1 w-full lg:max-w-md">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[#545f73] text-[20px]">
              search
            </span>
            <input
              id="search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm hoạt động..."
              className="w-full pl-10 pr-10 py-2.5 bg-[#eff4ff] rounded-lg text-[#0F172A] text-[14px] focus:bg-white focus:ring-2 focus:ring-[#00463b]/20 transition-all placeholder:text-[#545f73] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              title="Nói lệnh tìm kiếm hoặc tạo nhanh"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#545f73] hover:text-[#00463b] hover:bg-[#e5eeff] transition-colors cursor-pointer"
            >
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            <div className="flex items-center p-1 bg-[#eff4ff] rounded-lg gap-1 overflow-x-auto whitespace-nowrap">
              {[
                { key: 'all' as FilterTab, label: 'Tất cả', count: counts.all },
                { key: 'active' as FilterTab, label: 'Đang diễn ra', count: counts.active },
                { key: 'settlement' as FilterTab, label: 'Chờ quyết toán', count: counts.settlement },
                {
                  key: 'clarification' as FilterTab,
                  label: 'Cần làm rõ',
                  count: counts.clarification,
                },
                { key: 'completed' as FilterTab, label: 'Đã hoàn tất', count: counts.completed },
              ].map((t) => {
                const active = filterTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    data-tab={t.key}
                    onClick={() => setFilterTab(t.key)}
                    className={`filter-tab px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-[#00463b] shadow-xs'
                        : 'text-[#545f73] hover:text-[#0F172A]'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[11px] font-mono-num ${
                        t.key === 'clarification'
                          ? 'bg-[#FFFBEB] text-[#B45309]'
                          : active
                          ? 'bg-[#00463b]/10 text-[#00463b]'
                          : 'bg-[#e5eeff] text-[#545f73]'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Activity Cards 2-col Grid */}
        <section id="activity-cards-container" className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {filteredActivities.map((act) => {
            const isSelected = drawerActivityId === act.id;
            const visibleMembers = act.members.slice(0, 3);
            const extraCount = Math.max(0, act.totalMembers - visibleMembers.length);

            return (
              <article
                key={act.id}
                data-id={act.id}
                data-status={act.status}
                onClick={() => onOpenActivityDetail(act.id)}
                className={`activity-card bg-white rounded-xl p-4 sm:p-6 shadow-sm flex flex-col justify-between cursor-pointer group border transition-all duration-200 ${
                  isSelected
                    ? 'border-[#00463b] ring-2 ring-[#00463b] -translate-y-0.5 shadow-lg'
                    : 'border-[#E2E8F0]/60 hover:shadow-md'
                } ${act.status === 'completed' ? 'opacity-90 hover:opacity-100' : ''}`}
              >
                <div className="flex flex-col gap-3.5">
                  {/* Top Title & Status */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${getIconContainerStyle(
                          act.status
                        )}`}
                      >
                        <span className="material-symbols-outlined text-[22px]">{act.icon}</span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <h2 className="font-headline text-[17px] sm:text-[19px] font-semibold text-[#0F172A] group-hover:text-[#00463b] transition-colors leading-tight truncate">
                          {act.title}
                        </h2>
                        <span className="text-[12px] text-[#545f73] mt-0.5 truncate">
                          {act.groupName}
                        </span>
                      </div>
                    </div>
                    {getStatusBadge(act.status)}
                  </div>

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-3 divide-x divide-[#d7e2f2] rounded-lg bg-[#eff4ff] p-3">
                    <div className="flex min-w-0 flex-col items-center px-2 text-center">
                      <span className="font-mono-num text-[10px] text-[#545f73] uppercase">
                        Tổng chi phí
                      </span>
                      <span className="font-mono-num text-[13px] sm:text-[15px] text-[#0F172A] font-bold mt-0.5 truncate">
                        {formatVnd(act.totalCost)}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-col items-center px-2 text-center">
                      <span className="font-mono-num text-[10px] text-[#545f73] uppercase">
                        {act.status === 'completed' ? 'Đã quyết toán' : 'Bạn ứng trước'}
                      </span>
                      <span className="font-mono-num text-[13px] sm:text-[15px] text-[#00463b] font-bold mt-0.5 truncate">
                        {formatVnd(act.advancePaid)}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-col items-center px-2 text-center">
                      <span className="font-mono-num text-[10px] text-[#545f73] uppercase">
                        {act.status === 'completed' ? 'Còn lại' : 'Cần thu hồi'}
                      </span>
                      <span
                        className={`font-mono-num text-[13px] sm:text-[15px] font-bold mt-0.5 truncate ${
                          act.needToRecover > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        {formatVnd(act.needToRecover)}
                      </span>
                    </div>
                  </div>

                  {/* AI Notice */}
                  {act.aiNoticeTitle && (
                    <div
                      className={`p-2.5 rounded-lg flex items-start gap-2 ${
                        act.status === 'clarification'
                          ? 'bg-[#FFFBEB]'
                          : act.status === 'completed'
                          ? 'bg-[#F0FDF9]'
                          : 'bg-[#eff4ff]'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[18px] shrink-0 mt-0.5 ${
                          act.status === 'clarification'
                            ? 'text-[#B45309]'
                            : act.status === 'completed'
                            ? 'text-[#059669]'
                            : 'text-[#00463b]'
                        }`}
                      >
                        {act.status === 'clarification'
                          ? 'auto_fix_high'
                          : act.status === 'completed'
                          ? 'verified'
                          : 'splitscreen'}
                      </span>
                      <div className="flex flex-col">
                        <span
                          className={`text-[12px] font-semibold ${
                            act.status === 'clarification'
                              ? 'text-[#B45309]'
                              : act.status === 'completed'
                              ? 'text-[#059669]'
                              : 'text-[#0F172A]'
                          }`}
                        >
                          {act.aiNoticeTitle}
                        </span>
                        <p className="text-[12px] text-[#3f4946] mt-0.5 line-clamp-2">
                          {act.aiNoticeDesc}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Progress Bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-[#545f73]">
                        Tiến độ:{' '}
                        <strong className="text-[#0F172A] font-medium">
                          {act.settledCount}/{act.totalMembers} đã gửi
                        </strong>
                      </span>
                      <span className="font-mono-num text-[13px] text-[#059669] font-semibold">
                        {act.progressPercent}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#e5eeff] overflow-hidden">
                      <div
                        className="h-full bg-[#059669] rounded-full transition-all duration-500"
                        style={{ width: `${act.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Row: Avatars + Chi tiết CTA */}
                <div className="flex items-center justify-between gap-2 pt-3.5 mt-3.5 border-t border-[#e5eeff]">
                  <div className="flex items-center -space-x-2">
                    {visibleMembers.map((m, idx) => (
                      <div
                        key={m.id}
                        title={m.name}
                        className={`w-8 h-8 rounded-full font-mono-num text-[11px] font-semibold flex items-center justify-center shadow-xs border border-white ${
                          idx === 0
                            ? 'bg-[#00463b] text-white'
                            : idx === 1
                            ? 'bg-[#dce9ff] text-[#00463b]'
                            : 'bg-[#d8e3fb] text-[#111c2d]'
                        }`}
                      >
                        {m.initials}
                      </div>
                    ))}
                    {extraCount > 0 && (
                      <div className="w-8 h-8 rounded-full bg-[#eff4ff] text-[#545f73] font-mono-num text-[11px] font-semibold flex items-center justify-center shadow-xs border border-white">
                        +{extraCount}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <a
                      href={`#chi-tiet-${act.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenActivityDetail(act.id);
                      }}
                      title={`Xem chi tiết ${act.title}`}
                      className={`min-h-[38px] cursor-pointer px-3.5 py-1.5 rounded-lg font-semibold text-[13px] transition-all shadow-sm flex items-center gap-1 group/btn ${
                        act.status === 'completed'
                          ? 'bg-[#e5eeff] hover:bg-[#dce9ff] text-[#0F172A]'
                          : 'bg-[#00463b] hover:bg-[#083E36] text-white'
                      }`}
                    >
                      <span>Chi tiết</span>
                      <span className="material-symbols-outlined text-[16px] transition-transform group-hover/btn:translate-x-1">
                        arrow_forward
                      </span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}

          {filteredActivities.length === 0 && (
            <div className="lg:col-span-2 bg-white rounded-xl p-10 text-center border border-[#E2E8F0]">
              <span className="material-symbols-outlined text-[40px] text-[#545f73] mb-2">
                search_off
              </span>
              <p className="font-semibold text-[#0F172A]">Không tìm thấy hoạt động phù hợp</p>
              <p className="text-xs text-[#545f73] mt-1">
                Thử đổi từ khóa tìm kiếm hoặc tạo hoạt động mới với Trợ lý AI.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* SLIDE-OVER QUICK DRAWER */}
      {drawerActivity && (
        <>
          <div
            id="drawer-backdrop"
            className="fixed inset-0 z-[60] bg-[#213145]/40 backdrop-blur-xs transition-opacity duration-300"
            onClick={() => setDrawerActivityId(null)}
          />
          <aside
            id="activity-slide-drawer"
            className="fixed right-0 top-0 h-full w-full max-w-xl bg-white z-[65] shadow-2xl flex flex-col justify-between drawer-open"
          >
            <div className="h-16 px-4 sm:px-6 bg-white flex items-center justify-between border-b border-[#e5eeff] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[#00463b] text-[24px]">receipt</span>
                <div className="flex flex-col min-w-0">
                  <span
                    id="drawer-activity-title"
                    className="font-headline text-[17px] font-semibold text-[#0F172A] leading-tight truncate"
                  >
                    {drawerActivity.title}
                  </span>
                  <span id="drawer-activity-meta" className="font-mono-num text-[11px] text-[#545f73]">
                    {drawerActivity.groupName}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerActivityId(null)}
                className="w-8 h-8 rounded-lg hover:bg-[#e5eeff] flex items-center justify-center text-[#545f73] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col gap-5 custom-scrollbar">
              {/* Financial Summary */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-[#F0FDF9] to-[#eff4ff] flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                    Khoản cần hoàn trả cho bạn
                  </span>
                  <span
                    id="drawer-debt-amount"
                    className="font-mono-num text-[20px] font-bold text-[#E11D48] mt-0.5"
                  >
                    {formatVnd(drawerActivity.needToRecover)}
                  </span>
                </div>
                <div className="flex flex-col text-right">
                  <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                    Đã thu hồi được
                  </span>
                  <span
                    id="drawer-settled-amount"
                    className="font-mono-num text-[18px] font-bold text-[#059669] mt-0.5"
                  >
                    {formatVnd(drawerActivity.collectedAmount)}
                  </span>
                </div>
              </div>

              {/* Quick VietQR Block */}
              <div className="p-4 rounded-xl bg-[#eff4ff] flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[13px] text-[#0F172A] flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px] text-[#00463b]">
                      qr_code_2
                    </span>
                    Mã VietQR thu tiền 1-Chạm
                  </span>
                  <span className="font-mono-num text-[11px] text-[#545f73]">
                    {drawerActivity.organizerName} • {drawerActivity.bankName}
                  </span>
                </div>
                <p className="text-[12px] text-[#545f73]">
                  Mỗi thành viên quét mã sẽ tự động điền đúng số tiền còn thiếu và nội dung đối soát.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenVietQr(
                        formatVnd(drawerActivity.needToRecover),
                        `${drawerActivity.title} (${drawerActivity.groupName})`
                      )
                    }
                    className="flex-1 py-2 px-3 rounded-lg bg-[#00463b] hover:bg-[#083E36] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">qr_code</span>
                    Mở mã VietQR
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const publicLink = activityShareUrl(drawerActivity.shareSlug, window.location.origin);
                      navigator.clipboard?.writeText(publicLink);
                      onNotify(`Đã sao chép link: ${publicLink}`, 'content_copy', 'success');
                    }}
                    className="py-2 px-3 rounded-lg bg-white hover:bg-[#e5eeff] text-[#0F172A] text-[13px] font-semibold border border-[#E2E8F0] flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">content_copy</span>
                    Chép link
                  </button>
                </div>
              </div>

              {/* Member Obligations */}
              <div className="flex flex-col gap-2.5">
                <span className="font-mono-num text-[11px] text-[#545f73] uppercase tracking-wider font-semibold">
                  Nghĩa vụ thành viên ({drawerActivity.members.length})
                </span>
                <div className="flex flex-col gap-2">
                  {drawerActivity.members.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl border border-[#E2E8F0] bg-white flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#e5eeff] text-[#00463b] font-bold text-xs flex items-center justify-center">
                          {m.initials}
                        </div>
                        <div className="flex flex-col">
                          <span className="font-semibold text-[13px] text-[#0F172A]">{m.name}</span>
                          <span className="text-[11px] text-[#545f73]">
                            Phải chi: {formatVnd(m.shouldPay)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {m.paidStatus === 'unpaid' ? (
                          <button
                            type="button"
                            onClick={() =>
                              onNotify(`Đã gửi nhắc chuyển ${formatVnd(Math.abs(m.netBalance))} tới ${m.name}`, 'send', 'success')
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#FFF1F2] text-[#E11D48] font-semibold text-[11px] hover:bg-[#E11D48] hover:text-white transition-colors cursor-pointer"
                          >
                            Nhắc ({formatVnd(Math.abs(m.netBalance))})
                          </button>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] text-[11px] font-semibold">
                            {m.role === 'organizer' ? 'Đã ứng tiền' : 'Đã hoàn tất'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 sm:p-5 bg-[#eff4ff] border-t border-[#e5eeff] flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setDrawerActivityId(null)}
                className="px-4 py-2.5 rounded-lg bg-white text-[#0F172A] font-semibold text-[13px] border border-[#E2E8F0] cursor-pointer"
              >
                Đóng
              </button>
              <a
                id="drawer-full-page-btn"
                href={`#full-detail-${drawerActivity.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  const id = drawerActivity.id;
                  setDrawerActivityId(null);
                  onOpenActivityDetail(id);
                }}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#00463b] hover:bg-[#083E36] text-white font-semibold text-[13px] flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <span>Mở trang Chi tiết &amp; Quyết toán đầy đủ</span>
                <span className="material-symbols-outlined text-[18px]">open_in_new</span>
              </a>
            </div>
          </aside>
        </>
      )}

      {/* VOICE FAST ACTION MODAL */}
      {voiceModalOpen && (
        <div
          id="voice-fast-modal"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#213145]/60 backdrop-blur-sm"
          onClick={() => setVoiceModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#F0FDF9] via-white to-[#eff4ff] flex items-center justify-between border-b border-[#e5eeff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-lg bg-[#00463b] text-white flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[22px] animate-pulse">
                    graphic_eq
                  </span>
                </div>
                <div className="flex flex-col">
                  <h3 className="font-headline text-[18px] font-semibold text-[#0F172A]">
                    Trợ lý giọng nói AI PayMates
                  </h3>
                  <span className="font-mono-num text-[11px] text-[#545f73] uppercase tracking-wider">
                    Voice Fast Action
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVoiceModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-[#e5eeff] flex items-center justify-center text-[#545f73] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-6 flex flex-col items-center gap-4">
              <div className="w-20 h-20 rounded-full bg-[#F0FDF9] text-[#00463b] flex items-center justify-center relative shadow-sm">
                <span className="absolute inset-0 rounded-full border-2 border-[#00463b]/30 animate-ping pointer-events-none" />
                <span className="material-symbols-outlined text-[36px] text-[#00463b]">mic</span>
              </div>

              <div className="w-full p-3.5 rounded-xl bg-[#eff4ff] border border-[#e5eeff]">
                <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                  Văn bản AI ghi nhận tức thì
                </span>
                <textarea
                  rows={3}
                  value={voiceTranscript}
                  onChange={(e) => setVoiceTranscript(e.target.value)}
                  className="w-full mt-1.5 p-2 rounded-lg bg-white text-[#0F172A] text-[13px] font-medium border border-[#E2E8F0] focus:outline-none focus:border-[#00463b]"
                />
              </div>

              <div className="w-full flex flex-col gap-1.5">
                <span className="font-mono-num text-[11px] text-[#545f73] uppercase font-semibold">
                  Câu lệnh gợi ý khác
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVoiceTranscript(VOICE_SAMPLES[1])}
                    className="px-2.5 py-1 rounded-full bg-[#e5eeff] hover:bg-[#dce9ff] text-[#0F172A] text-[12px] cursor-pointer"
                  >
                    🍲 Ăn lẩu Haidilao chia 5 người...
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceTranscript(VOICE_SAMPLES[2])}
                    className="px-2.5 py-1 rounded-full bg-[#e5eeff] hover:bg-[#dce9ff] text-[#0F172A] text-[12px] cursor-pointer"
                  >
                    ☕ Cafe sáng 185k chia 3 người...
                  </button>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-[#eff4ff] flex items-center justify-between border-t border-[#e5eeff]">
              <button
                type="button"
                onClick={() => setVoiceModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-white hover:bg-[#e5eeff] text-[#0F172A] font-semibold text-[13px] cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoiceModalOpen(false);
                  onOpenAiCreate(voiceTranscript);
                }}
                className="px-4 py-2.5 rounded-lg bg-[#00463b] hover:bg-[#083E36] text-white font-semibold text-[13px] shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
                <span>Phân tích &amp; Chuyển sang Tạo Hoạt Động AI</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </ShellLayout>
  );
};
