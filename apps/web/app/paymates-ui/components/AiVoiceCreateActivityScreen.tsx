'use client';

import React, { useMemo } from 'react';
import { ActivityVoiceDraft } from '../agent/activityDraft';

interface AiVoiceCreateActivityScreenProps {
  draft: ActivityVoiceDraft;
  userName: string;
  onClose: () => void;
}

function displayValue(value: string | null | undefined, fallback = 'AI đang chờ thông tin...') {
  return value?.trim() ? value : fallback;
}

export const AiVoiceCreateActivityScreen: React.FC<AiVoiceCreateActivityScreenProps> = ({ draft, userName, onClose }) => {
  const memberNames = useMemo(() => draft.members.map((member) => member.name).filter(Boolean), [draft.members]);
  const phaseLabel = draft.phase === 'submitting'
    ? 'Đang gửi yêu cầu tạo hoạt động'
    : draft.phase === 'confirming'
      ? 'Đang chờ bạn xác nhận bằng giọng nói'
      : draft.phase === 'success'
        ? 'Đã tạo hoạt động thành công'
        : draft.phase === 'error'
          ? 'Chưa thể tạo hoạt động'
          : draft.phase === 'processing'
            ? 'AI đang xử lý thông tin'
            : 'AI đang thu thập thông tin';

  return <div className="min-h-[calc(100vh-4rem)] bg-[#f8f9ff] px-4 pb-12 pt-7 sm:px-8">
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0d765f]">Voice workflow</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-[#073f38]">Tạo hoạt động mới cùng AI</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Xin chào {userName}. Hãy nói thông tin hoạt động, AI sẽ tự điền vào bản nháp và hỏi lại phần còn thiếu.</p></div>
        <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 shadow-sm hover:bg-slate-50">Thoát</button>
      </div>

      <div className="rounded-[28px] border border-[#d8eee8] bg-white p-4 shadow-[0_14px_40px_rgba(0,70,59,0.08)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4"><div className="flex items-center gap-2"><span className={`h-3 w-3 rounded-full ${draft.phase === 'error' ? 'bg-rose-500' : draft.phase === 'success' ? 'bg-emerald-500' : 'bg-[#35b895] animate-pulse'}`} /><span className="text-sm font-semibold text-[#0d765f]">{phaseLabel}</span></div>{draft.phase === 'confirming' && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Hãy nói “xác nhận” để tiếp tục</span>}</div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <ReadOnlyField label="Tên hoạt động" value={draft.title} pending={!draft.title} />
          <ReadOnlyField label="Thời gian" value={displayValue(draft.startsAt, 'Chưa có thời gian cụ thể')} pending={!draft.startsAt} />
          <ReadOnlyField label="Mô tả" value={draft.description} pending={!draft.description} wide />
          <ReadOnlyField label="Thành viên" value={memberNames.length ? memberNames.join(' · ') : ''} pending={!memberNames.length} wide />
        </div>

        <div className="mt-5 rounded-2xl border border-dashed border-[#b8e8dc] bg-[#F4FFFC] p-4"><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-bold text-[#073f38]">Hóa đơn nhận được</h2><span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#0d765f]">{draft.receipts.length}</span></div>{draft.receipts.length > 0 ? <div className="mt-3 space-y-2">{draft.receipts.map((receipt, index) => <div key={`${receipt.title}-${index}`} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-sm"><span className="truncate text-slate-700">{receipt.title}</span><strong className="shrink-0 text-[#073f38]">{receipt.amount.toLocaleString('vi-VN')} ₫</strong></div>)}</div> : <p className="mt-2 text-sm text-slate-400">AI sẽ thêm hóa đơn nếu bạn nhắc đến trong voice.</p>}</div>

        {draft.missing.length > 0 && draft.phase !== 'success' && <div className="mt-5 rounded-2xl bg-amber-50 p-4"><p className="text-xs font-bold uppercase tracking-wide text-amber-700">AI cần hỏi thêm</p><p className="mt-2 text-sm text-amber-900">{draft.missing.join(' · ')}</p></div>}
        {draft.transcript && <div className="mt-5 rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Voice đang nhận</p><p className="mt-2 text-sm italic leading-6 text-slate-600">{draft.transcript}</p></div>}
        {draft.error && <div className="mt-5 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{draft.error}</div>}
      </div>
    </div>
  </div>;
};

function ReadOnlyField({ label, value, pending, wide = false }: { label: string; value: string; pending: boolean; wide?: boolean }) {
  return <div className={wide ? 'md:col-span-2' : ''}><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">{label}</label><div aria-readonly="true" className={`min-h-12 rounded-xl border px-4 py-3 text-sm ${pending ? 'border-dashed border-slate-200 bg-slate-50 text-slate-400' : 'border-[#b8e8dc] bg-[#F4FFFC] text-slate-800'}`}>{value || 'AI đang chờ thông tin...'}</div></div>;
}
