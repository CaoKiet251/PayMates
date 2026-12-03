import React, { useState } from 'react';
import { IdentityDebtStatus, SavedGroup, SavedIdentity, ScreenId } from '../types';
import { formatVnd, getInitials } from '../data/seedData';
import { ShellLayout } from '../components/ShellLayout';
import { QrCodeGraphic } from '../components/QrCodeGraphic';

interface GroupsScreenProps {
  userName: string;
  groups: SavedGroup[];
  identities: SavedIdentity[];
  onNavigate: (screen: ScreenId) => void;
  onOpenAgent: () => void;
  onLogout: () => void;
  onAddGroup: (group: SavedGroup) => void;
  onUpdateGroup: (group: SavedGroup) => void;
  onAddIdentity: (identity: SavedIdentity) => void;
  onUpdateIdentity: (identity: SavedIdentity) => void;
  onOpenOcrModalFromGroup: (group: SavedGroup) => void;
  initialActiveTab?: 'groups' | 'identities';
  onActiveTabChange?: (tab: 'groups' | 'identities') => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

const PAGE_SIZE = 5;

export const GroupsScreen: React.FC<GroupsScreenProps> = ({
  userName,
  groups,
  identities,
  onNavigate,
  onOpenAgent,
  onLogout,
  onAddGroup,
  onUpdateGroup,
  onAddIdentity,
  onUpdateIdentity,
  onOpenOcrModalFromGroup,
  initialActiveTab = 'groups',
  onActiveTabChange,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'groups' | 'identities'>(initialActiveTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | IdentityDebtStatus>('all');
  const [page, setPage] = useState(1);

  // Modals
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<SavedGroup | null>(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupNoteInput, setGroupNoteInput] = useState('');
  const [groupEmoji, setGroupEmoji] = useState('🏕️');
  const [groupMemberNames, setGroupMemberNames] = useState<string[]>([
    'Minh Trí',
    'An Nguyễn',
    'Lê Bình',
    'Tuấn Kiệt',
  ]);

  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingIdentity, setEditingIdentity] = useState<SavedIdentity | null>(null);
  const [aiPersonPrompt, setAiPersonPrompt] = useState('');
  const [isParsingPerson, setIsParsingPerson] = useState(false);
  const [personName, setPersonName] = useState('');
  const [personPhone, setPersonPhone] = useState('');
  const [personBank, setPersonBank] = useState('Techcombank');
  const [personAccount, setPersonAccount] = useState('');
  const [personHolder, setPersonHolder] = useState('');

  const [quickQrPerson, setQuickQrPerson] = useState<SavedIdentity | null>(null);

  const counts = {
    all: identities.length,
    debt: identities.filter((i) => i.status === 'debt').length,
    settled: identities.filter((i) => i.status === 'settled').length,
    pending: identities.filter((i) => i.status === 'pending').length,
  };

  const filteredIdentities = identities.filter((item) => {
    const matchesFilter = statusFilter === 'all' || item.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.phone.toLowerCase().includes(q) ||
      item.bank.toLowerCase().includes(q) ||
      item.accountNumber.toLowerCase().includes(q) ||
      (item.alias && item.alias.toLowerCase().includes(q));
    return matchesFilter && matchesSearch;
  });

  const totalPages = Math.max(1, Math.ceil(filteredIdentities.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedIdentities = filteredIdentities.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const openCreateGroup = (group?: SavedGroup) => {
    if (group) {
      setEditingGroup(group);
      setGroupNameInput(group.name);
      setGroupNoteInput(group.description);
      setGroupEmoji(group.emoji);
      setGroupMemberNames(group.memberNames);
    } else {
      setEditingGroup(null);
      setGroupNameInput('');
      setGroupNoteInput('');
      setGroupEmoji('🏕️');
      setGroupMemberNames(['Minh Trí', 'An Nguyễn', 'Lê Bình', 'Tuấn Kiệt']);
    }
    setGroupModalOpen(true);
  };

  const handleSaveGroup = () => {
    if (!groupNameInput.trim()) {
      onNotify('Vui lòng nhập tên nhóm.', 'warning', 'error');
      return;
    }
    if (editingGroup) {
      onUpdateGroup({
        ...editingGroup,
        name: groupNameInput.trim(),
        description: groupNoteInput.trim() || 'Nhóm chi tiêu chung',
        emoji: groupEmoji,
        memberNames: groupMemberNames,
        memberCount: groupMemberNames.length,
      });
      onNotify(`Đã cập nhật nhóm "${groupNameInput.trim()}"`, 'check_circle', 'success');
    } else {
      onAddGroup({
        id: `grp-${Date.now()}`,
        name: groupNameInput.trim(),
        description: groupNoteInput.trim() || 'Chia đều chi tiêu nhóm',
        emoji: groupEmoji,
        memberCount: groupMemberNames.length,
        memberNames: groupMemberNames,
      });
      onNotify(`Đã tạo nhóm mới "${groupNameInput.trim()}"`, 'check_circle', 'success');
    }
    setGroupModalOpen(false);
  };

  const openCreatePerson = (person?: SavedIdentity) => {
    if (person) {
      setEditingIdentity(person);
      setPersonName(person.name);
      setPersonPhone(person.phone);
      setPersonBank(person.bank);
      setPersonAccount(person.accountNumber);
      setPersonHolder(person.accountHolder);
    } else {
      setEditingIdentity(null);
      setPersonName('');
      setPersonPhone('');
      setPersonBank('Techcombank');
      setPersonAccount('');
      setPersonHolder('');
    }
    setAiPersonPrompt('');
    setPersonModalOpen(true);
  };

  const handleAiParsePerson = async () => {
    onNotify('Tách thông tin thành viên bằng AI đang tạm hoãn vì chưa cấu hình API key.', 'info');
    return;
    /*
    const prompt =
      aiPersonPrompt.trim() ||
      'Thêm Hoàng Anh Cầu Lông 0912345678 Techcombank 19036888209888';
    setIsParsingPerson(true);
    try {
      const resp = await fetch('/api/v1/ai/parse-person', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Không trích xuất được thông tin.');
      }
      if (data.name) setPersonName(data.name);
      if (data.phone) setPersonPhone(data.phone);
      if (data.bank) setPersonBank(data.bank);
      if (data.accountNumber) setPersonAccount(data.accountNumber);
      if (data.accountHolder) setPersonHolder(data.accountHolder);
      onNotify('AI đã điền tự động thông tin thành viên!', 'auto_awesome', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối Gemini AI.';
      onNotify(msg, 'error', 'error');
    } finally {
      setIsParsingPerson(false);
    }
    */
  };

  const handleSavePerson = () => {
    if (!personName.trim()) {
      onNotify('Vui lòng nhập tên thành viên.', 'warning', 'error');
      return;
    }
    const cleanName = personName.trim();
    const holder =
      personHolder.trim() ||
      cleanName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();

    if (editingIdentity) {
      onUpdateIdentity({
        ...editingIdentity,
        name: cleanName,
        initials: getInitials(cleanName),
        phone: personPhone.trim() || '0900 000 000',
        bank: personBank,
        accountNumber: personAccount.trim() || '1903000000000',
        accountHolder: holder,
      });
      onNotify(`Đã cập nhật danh tính ${cleanName}`, 'check_circle', 'success');
    } else {
      onAddIdentity({
        id: `id-${Date.now()}`,
        code: `#PER-${identities.length + 1}`,
        name: cleanName,
        initials: getInitials(cleanName),
        phone: personPhone.trim() || '0900 123 456',
        bank: personBank,
        accountNumber: personAccount.trim() || '19036888112233',
        accountHolder: holder,
        status: 'settled',
      });
      onNotify(`Đã thêm danh tính ${cleanName} vào sổ!`, 'person_add', 'success');
    }
    setPersonModalOpen(false);
  };

  return (
    <ShellLayout
      activeTab="groups"
      userName={userName}
      onNavigate={onNavigate}
      onOpenAgent={onOpenAgent}
      onLogout={onLogout}
      onNotify={(msg) => onNotify(msg)}
    >
      <div className="px-4 sm:px-6 lg:px-10 py-4 sm:py-6 max-w-[1440px] w-full mx-auto flex flex-col gap-4 sm:gap-6 pb-20">
        {/* Header & Primary Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1 max-w-2xl">
            <h1 className="font-headline text-[24px] sm:text-[28px] lg:text-[32px] font-bold text-[#0F172A] tracking-tight">
              Nhóm &amp; Danh Tính Đã Lưu
            </h1>
            <p className="text-[13px] sm:text-[14px] text-[#545f73]">
              Quản lý các nhóm bạn bè và danh sách danh tính thành viên để tạo hoạt động 1 chạm
            </p>
          </div>
          <div className="flex flex-row items-center gap-2 w-full sm:w-auto">
            <button
              id="btn-open-modal-person"
              type="button"
              onClick={() => openCreatePerson()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-lg bg-white text-[#00463b] font-semibold text-xs sm:text-[14px] shadow-sm border border-[#E2E8F0] hover:bg-[#F0FDF9] transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span className="whitespace-nowrap">+ Thêm danh tính mới</span>
            </button>
            <button
              id="btn-open-modal-group"
              type="button"
              onClick={() => openCreateGroup()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-5 py-2.5 rounded-lg bg-[#0d5f52] text-white font-semibold text-xs sm:text-[14px] shadow-md hover:bg-[#00463b] transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">group_add</span>
              <span className="whitespace-nowrap">+ Tạo nhóm mới</span>
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="bg-white rounded-xl p-1.5 shadow-sm flex items-center justify-between overflow-x-auto border border-[#E2E8F0]/50">
          <div className="flex items-center gap-1 min-w-max">
            <button
              id="tab-btn-groups"
              type="button"
                  onClick={() => { setActiveTab('groups'); onActiveTabChange?.('groups'); }}
              className={`px-4 py-2.5 rounded-lg font-semibold text-xs sm:text-[14px] flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'groups'
                  ? 'bg-[#00463b] text-white shadow-sm'
                  : 'text-[#545f73] hover:text-[#0F172A] hover:bg-[#e5eeff]'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">group_work</span>
              <span>Nhóm đã lưu</span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono-num text-[10px] ${
                  activeTab === 'groups'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#e5eeff] text-[#545f73]'
                }`}
              >
                {groups.length}
              </span>
            </button>

            <button
              id="tab-btn-identities"
              type="button"
                  onClick={() => { setActiveTab('identities'); onActiveTabChange?.('identities'); }}
              className={`px-4 py-2.5 rounded-lg font-semibold text-xs sm:text-[14px] flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'identities'
                  ? 'bg-[#00463b] text-white shadow-sm'
                  : 'text-[#545f73] hover:text-[#0F172A] hover:bg-[#e5eeff]'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">person_search</span>
              <span>Sổ danh tính người dùng</span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono-num text-[10px] ${
                  activeTab === 'identities'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#e5eeff] text-[#545f73]'
                }`}
              >
                {identities.length}
              </span>
            </button>
          </div>
        </div>

        {/* TAB 1: SAVED GROUPS */}
        {activeTab === 'groups' && (
          <div id="view-groups" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groups.map((grp) => (
              <div
                key={grp.id}
                className="bg-white rounded-xl p-4 sm:p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4 group border border-[#E2E8F0]/60"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#F0FDF9] text-[#00463b] flex items-center justify-center text-[22px] shrink-0">
                        {grp.emoji}
                      </div>
                      <div className="flex flex-col">
                        <h3 className="font-headline text-[17px] sm:text-[19px] font-semibold text-[#0F172A] group-hover:text-[#00463b] transition-colors leading-tight">
                          {grp.name}
                        </h3>
                        <span className="text-xs text-[#545f73] line-clamp-1">
                          {grp.description}
                        </span>
                      </div>
                    </div>
                    {grp.isDefault ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[10px] shrink-0 font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" />
                        Mặc định / Thường dùng
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#e5eeff] text-[#545f73] font-mono-num text-[10px] shrink-0 font-semibold">
                        {grp.memberCount} Thành viên
                      </span>
                    )}
                  </div>

                  <div className="mt-2 pt-1 flex flex-col gap-1.5">
                    <span className="font-mono-num text-[11px] text-[#545f73] uppercase tracking-wider">
                      Thành viên cố định ({grp.memberNames.length} người)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {grp.memberNames.slice(0, 6).map((name, i) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#e5eeff] text-[#0F172A] text-xs"
                        >
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                              i === 0
                                ? 'bg-[#00463b] text-white'
                                : 'bg-[#d3e4fe] text-[#545f73]'
                            }`}
                          >
                            {getInitials(name)}
                          </span>
                          <span>{name}</span>
                        </span>
                      ))}
                      {grp.memberNames.length > 6 && (
                        <span className="px-2.5 py-1 rounded-lg bg-[#eff4ff] text-[#545f73] text-xs">
                          +{grp.memberNames.length - 6} người khác
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E2E8F0]/50 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenOcrModalFromGroup(grp)}
                    className="btn-create-act-group px-3.5 sm:px-4 py-2 rounded-lg bg-[#0d5f52] text-white font-semibold text-xs sm:text-[13px] hover:bg-[#00463b] transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">receipt_long</span>
                    <span>Tạo hoạt động</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateGroup(grp)}
                    className="px-3 py-2 rounded-lg bg-[#e5eeff] text-[#545f73] hover:text-[#0F172A] font-semibold text-xs sm:text-[13px] transition-colors cursor-pointer"
                  >
                    Sửa thành viên
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 2: SAVED IDENTITIES DIRECTORY */}
        {activeTab === 'identities' && (
          <div id="view-identities" className="flex flex-col gap-4">
            <div className="bg-white rounded-xl p-3 sm:p-4 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 border border-[#E2E8F0]/50">
              <div className="flex-1 relative">
                <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[#545f73] text-[20px]">
                  search
                </span>
                <input
                  id="input-search-identities"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm theo tên, SĐT, ngân hàng hoặc STK..."
                  className="w-full pl-11 pr-4 py-2.5 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none focus:ring-2 focus:ring-[#00463b]/20 placeholder:text-[#545f73]/70"
                />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { key: 'all' as const, label: `Tất cả (${counts.all})` },
                  { key: 'debt' as const, label: `Còn nợ (${counts.debt})` },
                  { key: 'settled' as const, label: `Đã tất toán (${counts.settled})` },
                  { key: 'pending' as const, label: `Chờ đối soát (${counts.pending})` },
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(chip.key);
                      setPage(1);
                    }}
                    className={`identity-filter-chip px-3 py-1.5 rounded-lg font-semibold text-xs sm:text-[13px] transition-all whitespace-nowrap cursor-pointer ${
                      statusFilter === chip.key
                        ? 'bg-[#00463b] text-white'
                        : 'bg-[#eff4ff] text-[#545f73] hover:text-[#0F172A]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm overflow-hidden flex flex-col border border-[#E2E8F0]/50">
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-[#eff4ff] text-[#545f73] font-mono-num text-[11px] uppercase tracking-wider border-b border-[#E2E8F0]/50">
                      <th className="py-3 px-4 whitespace-nowrap">Thành viên &amp; Biệt danh</th>
                      <th className="py-3 px-4 whitespace-nowrap">Tài khoản nhận tiền (VietQR)</th>
                      <th className="py-3 px-4 whitespace-nowrap">Trạng thái công nợ</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody id="identities-table-body" className="text-[#0F172A] text-sm">
                    {paginatedIdentities.map((person) => (
                      <tr
                        key={person.id}
                        className="hover:bg-[#eff4ff]/70 transition-colors identity-row border-b border-[#E2E8F0]/50"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-[#F0FDF9] text-[#00463b] flex items-center justify-center font-mono-num text-[13px] font-semibold shrink-0">
                              {person.initials}
                            </div>
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-[#0F172A]">{person.name}</span>
                                {person.alias && (
                                  <span className="text-[11px] text-[#545f73]">({person.alias})</span>
                                )}
                              </div>
                              <span className="font-mono-num text-[11px] text-[#545f73]">
                                {person.phone}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[#00463b] text-sm">
                                {person.bank}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#F0FDF9] text-[#059669] font-mono-num text-[9px] font-bold border border-[#059669]/20">
                                VIETQR
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-num text-sm font-medium text-[#0F172A]">
                                {person.accountNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(person.accountNumber);
                                  onNotify(`Đã sao chép STK: ${person.accountNumber}`, 'content_copy', 'success');
                                }}
                                title="Sao chép STK"
                                className="copy-trigger text-[#545f73] hover:text-[#00463b] p-0.5 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  content_copy
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setQuickQrPerson(person)}
                                title="Xem mã VietQR"
                                className="btn-quick-qr text-[#00463b] hover:text-[#059669] p-0.5 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[16px]">
                                  qr_code_2
                                </span>
                              </button>
                            </div>
                            <span className="font-mono-num text-[11px] text-[#545f73] uppercase tracking-wider">
                              {person.accountHolder}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {person.status === 'settled' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0FDF9] text-[#059669] font-mono-num text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" />
                              Đã tất toán
                            </span>
                          ) : person.status === 'debt' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF1F2] text-[#E11D48] font-mono-num text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48]" />
                              Còn nợ {formatVnd(person.debtAmount || 0)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[#B45309] font-mono-num text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
                              Đang chờ đối soát
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => openCreatePerson(person)}
                              title="Chỉnh sửa danh tính"
                              className="w-8 h-8 rounded-full bg-[#e5eeff] text-[#545f73] hover:text-[#00463b] hover:bg-[#F0FDF9] transition-all flex items-center justify-center cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[18px]">edit</span>
                            </button>
                            {person.status === 'debt' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onNotify(
                                    `Đã gửi thông báo nhắc nợ ${formatVnd(
                                      person.debtAmount || 0
                                    )} tới ${person.name}!`,
                                    'notifications_active',
                                    'success'
                                  )
                                }
                                title="Nhắc nợ"
                                className="w-8 h-8 rounded-full bg-[#E11D48] text-white hover:bg-[#ba1a1a] transition-all shadow-sm flex items-center justify-center cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[18px]">
                                  notifications_active
                                </span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled
                                className="w-8 h-8 rounded-full bg-[#eff4ff] text-[#545f73]/40 flex items-center justify-center cursor-not-allowed"
                              >
                                <span className="material-symbols-outlined text-[18px]">
                                  notifications_off
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 bg-[#eff4ff] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#545f73]">
                <span id="identities-count-label">
                  Hiển thị {paginatedIdentities.length} trên tổng số {filteredIdentities.length}{' '}
                  danh tính
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded bg-white text-[#545f73] hover:text-[#0F172A] disabled:opacity-50 font-mono-num cursor-pointer"
                  >
                    TRƯỚC
                  </button>
                  <span className="px-2 py-1 font-mono-num text-[#00463b] font-semibold">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded bg-white text-[#545f73] hover:text-[#0F172A] disabled:opacity-50 font-mono-num cursor-pointer"
                  >
                    SAU
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* CREATE / EDIT GROUP MODAL */}
      {groupModalOpen && (
        <div
          id="modal-create-group"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onClick={() => setGroupModalOpen(false)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full shadow-2xl p-4 sm:p-6 flex flex-col gap-4 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1 border-b border-[#E2E8F0]/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#00463b] text-white flex items-center justify-center shadow-sm">
                  <span className="material-symbols-outlined text-[20px]">group_add</span>
                </div>
                <div>
                  <h2 className="font-headline text-[18px] font-semibold text-[#0F172A]">
                    {editingGroup ? 'Chỉnh sửa nhóm bạn' : 'Tạo nhóm bạn mới'}
                  </h2>
                  <span className="font-mono-num text-[11px] text-[#545f73]">
                    Lưu nhóm thường xuyên đi chơi để chia tiền thần tốc
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="text-[#545f73] hover:text-[#0F172A] p-1 rounded-lg hover:bg-[#e5eeff] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <div className="col-span-1">
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">Biểu tượng</label>
                <select
                  value={groupEmoji}
                  onChange={(e) => setGroupEmoji(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#eff4ff] text-lg text-center"
                >
                  {['🏕️', '🏸', '💻', '📐', '🍜', '✈️', '🎉'].map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-3">
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Tên nhóm bạn <span className="text-[#E11D48]">*</span>
                </label>
                <input
                  type="text"
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="Ví dụ: Team Ăn Trưa, Nhóm Leo Núi..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none focus:ring-2 focus:ring-[#00463b]/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Ghi chú mục đích (tùy chọn)
              </label>
              <input
                type="text"
                value={groupNoteInput}
                onChange={(e) => setGroupNoteInput(e.target.value)}
                placeholder="Ví dụ: Chia đều tiền xe & ăn uống"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none focus:ring-2 focus:ring-[#00463b]/20"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[#0F172A]">
                Chọn nhanh thành viên đã lưu ({groupMemberNames.length})
              </span>
              <div className="p-2.5 rounded-lg bg-[#eff4ff] max-h-40 overflow-y-auto custom-scrollbar flex flex-col gap-1.5">
                {Array.from(new Set(['Minh Trí', ...identities.map((i) => i.name)])).map((name) => {
                  const checked = groupMemberNames.includes(name);
                  return (
                    <label
                      key={name}
                      className="flex items-center justify-between p-2 rounded hover:bg-[#e5eeff] cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setGroupMemberNames((prev) =>
                              prev.includes(name)
                                ? prev.filter((n) => n !== name)
                                : [...prev, name]
                            )
                          }
                          className="w-4 h-4 rounded text-[#00463b]"
                        />
                        <span className="text-sm text-[#0F172A] font-medium">{name}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#E2E8F0]/50">
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#e5eeff] text-[#545f73] font-semibold text-sm cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleSaveGroup}
                className="px-5 py-2 rounded-lg bg-[#0d5f52] text-white font-semibold text-sm shadow-md hover:bg-[#00463b] flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">check</span>
                <span>Lưu nhóm bạn</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT PERSON MODAL */}
      {personModalOpen && (
        <div
          id="modal-create-person"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onClick={() => setPersonModalOpen(false)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full shadow-2xl p-4 sm:p-6 flex flex-col gap-4 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1 border-b border-[#E2E8F0]/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#00463b] text-white flex items-center justify-center shadow-sm">
                  <span className="material-symbols-outlined text-[20px]">person_add</span>
                </div>
                <div>
                  <h2 className="font-headline text-[18px] font-semibold text-[#0F172A]">
                    {editingIdentity ? 'Chỉnh sửa danh tính' : 'Thêm danh tính thành viên'}
                  </h2>
                  <span className="font-mono-num text-[11px] text-[#545f73]">
                    Tạo người tham gia mới không cần tài khoản
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPersonModalOpen(false)}
                className="text-[#545f73] hover:text-[#0F172A] p-1 rounded-lg hover:bg-[#e5eeff] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>

            {false && !editingIdentity && (
              <div className="bg-[#F0FDF9] rounded-xl p-3 border border-[#059669]/20 flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-[#00463b]">
                  Trích xuất tự động với Gemini AI
                </span>
                <div className="relative flex items-center gap-1.5">
                  <input
                    id="input-ai-person-prompt"
                    type="text"
                    value={aiPersonPrompt}
                    onChange={(e) => setAiPersonPrompt(e.target.value)}
                    placeholder="VD: Thêm Hoàng Anh 0912345678 Techcombank 19036888209888"
                    className="flex-1 px-3 py-2 rounded-lg bg-white text-[#0F172A] text-xs focus:outline-none focus:ring-2 focus:ring-[#00463b]/20"
                  />
                  <button
                    type="button"
                    disabled={isParsingPerson}
                    onClick={handleAiParsePerson}
                    className="px-3 py-2 rounded-lg bg-[#0d5f52] text-white hover:bg-[#00463b] disabled:opacity-60 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
                    <span>{isParsingPerson ? 'Đang tách...' : 'Tách AI'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Tên thường gọi / Họ tên <span className="text-[#E11D48]">*</span>
                </label>
                <input
                  type="text"
                  value={personName}
                  onChange={(e) => setPersonName(e.target.value)}
                  placeholder="Ví dụ: Hoàng Anh"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Số điện thoại
                </label>
                <input
                  type="text"
                  value={personPhone}
                  onChange={(e) => setPersonPhone(e.target.value)}
                  placeholder="0912 345 678"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Ngân hàng thụ hưởng
                </label>
                <select
                  value={personBank}
                  onChange={(e) => setPersonBank(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm cursor-pointer"
                >
                  {['Techcombank', 'Vietcombank', 'MBBank', 'ACB', 'VPBank', 'TPBank'].map(
                    (b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Số tài khoản (STK)
                </label>
                <input
                  type="text"
                  value={personAccount}
                  onChange={(e) => setPersonAccount(e.target.value)}
                  placeholder="Nhập số tài khoản"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#eff4ff] text-[#0F172A] text-sm focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#E2E8F0]/50">
              <button
                type="button"
                onClick={() => setPersonModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#e5eeff] text-[#545f73] font-semibold text-sm cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleSavePerson}
                className="px-5 py-2 rounded-lg bg-[#0d5f52] text-white font-semibold text-sm shadow-md hover:bg-[#00463b] flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">check</span>
                <span>Lưu danh tính</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK QR PREVIEW MODAL */}
      {quickQrPerson && (
        <div
          id="modal-qr-preview"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onClick={() => setQuickQrPerson(null)}
        >
          <div
            className="bg-white rounded-xl max-w-sm w-full shadow-2xl p-6 flex flex-col items-center gap-4 relative text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQuickQrPerson(null)}
              className="absolute top-4 right-4 text-[#545f73] hover:text-[#0F172A] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]">close</span>
            </button>
            <div className="flex flex-col items-center gap-1">
              <span className="font-mono-num text-[11px] text-[#00463b] uppercase font-semibold">
                VietQR Thanh Toán
              </span>
              <h3 className="font-headline text-[20px] font-semibold text-[#0F172A]">
                {quickQrPerson.name}
              </h3>
              <p className="text-xs text-[#545f73]">
                {quickQrPerson.bank} • {quickQrPerson.accountNumber}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#eff4ff] flex items-center justify-center shadow-inner">
              <QrCodeGraphic sizeClass="w-44 h-44" />
            </div>
            <div className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#eff4ff] text-xs">
              <span className="font-mono-num font-semibold text-[#0F172A]">
                {quickQrPerson.accountNumber}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(quickQrPerson.accountNumber);
                  onNotify(`Đã sao chép STK ${quickQrPerson.accountNumber}`, 'content_copy', 'success');
                }}
                className="px-2.5 py-1 rounded bg-[#00463b] text-white font-mono-num text-[11px] hover:bg-[#083E36] cursor-pointer"
              >
                Sao chép
              </button>
            </div>
          </div>
        </div>
      )}
    </ShellLayout>
  );
};
