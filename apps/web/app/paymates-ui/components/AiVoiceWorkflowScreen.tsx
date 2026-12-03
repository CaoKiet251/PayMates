'use client';

import React from 'react';
import type { ActivityVoiceWorkflowDraft } from '../agent/activityDraft';

interface AiVoiceWorkflowScreenProps {
  draft: ActivityVoiceWorkflowDraft;
  onClose: () => void;
}

const WORKFLOW_LABELS: Record<ActivityVoiceWorkflowDraft['surface'], string> = {
  update_activity: 'Cập nhật hoạt động',
  add_invoice: 'Thêm hóa đơn',
  update_invoice: 'Cập nhật hóa đơn',
  split_invoice: 'Chia hóa đơn',
  resolve_clarification: 'Làm rõ phân bổ',
  settlement: 'Quyết toán',
  send_reminder: 'Nhắc thanh toán',
};

const PHASE_LABELS: Record<ActivityVoiceWorkflowDraft['phase'], string> = {
  collecting: 'AI đang thu thập thông tin',
  processing: 'AI đang xử lý thông tin',
  confirming: 'Đang chờ bạn xác nhận bằng giọng nói',
  submitting: 'Đang gửi yêu cầu',
  success: 'Đã thực hiện thành công',
  error: 'Chưa thể thực hiện thao tác',
};

export const AiVoiceWorkflowScreen: React.FC<AiVoiceWorkflowScreenProps> = ({ draft, onClose }) => {
  const workflowLabel = WORKFLOW_LABELS[draft.surface];
  const phaseLabel = PHASE_LABELS[draft.phase];

  return (
    <section className="pointer-events-none fixed inset-x-0 top-[5rem] z-20 px-4 sm:px-8" aria-label={`AI stream ${workflowLabel}`}>
      <div className="pointer-events-auto mx-auto w-full max-w-6xl rounded-[24px] border border-[#d8eee8] bg-white/95 p-4 shadow-[0_18px_50px_rgba(0,70,59,0.14)] backdrop-blur sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#0d765f]">
              <span className={`h-2.5 w-2.5 rounded-full ${draft.phase === 'error' ? 'bg-rose-500' : draft.phase === 'success' ? 'bg-emerald-500' : 'animate-pulse bg-[#35b895]'}`} />
              AI đang hỗ trợ · {workflowLabel}
            </div>
            <p className="mt-2 text-sm font-semibold text-[#073f38]">{phaseLabel}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100" aria-label="Đóng dữ liệu AI">
            Ẩn
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {draft.fields.map((field, index) => (
            <div key={`${field.label}-${index}`} className="min-h-16 rounded-xl border border-[#b8e8dc] bg-[#F4FFFC] px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{field.label}</p>
              <p className="mt-1 text-sm text-slate-800">{field.value || 'AI đang chờ thông tin...'}</p>
            </div>
          ))}
        </div>

        {draft.missing.length > 0 && draft.phase !== 'success' && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">AI cần hỏi thêm: {draft.missing.join(' · ')}</p>
        )}
        {draft.transcript && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm italic text-slate-600">{draft.transcript}</p>}
        {draft.error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{draft.error}</p>}
      </div>
    </section>
  );
};
