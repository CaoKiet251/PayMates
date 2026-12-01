import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Activity, SavedGroup, SavedIdentity } from '../types';
import { formatVnd, getInitials } from '../data/seedData';
import { paymatesApi } from '../api';

interface AiCreateActivityModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPrompt?: string;
  initialGroupId?: string;
  userName?: string;
  savedGroups: SavedGroup[];
  savedIdentities: SavedIdentity[];
  onCreateActivity: (activity: Activity) => Promise<boolean> | boolean;
  onCreateGroupClick?: () => void;
  onOpenOcrWithImage?: (file: File) => void;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

const PROMPT_CHIPS = [
  'Cuối tuần đi cắm trại Ba Vì 2N1Đ với Minh Trí, Lê Bình, Đỗ Mai, Trần Hoàng. Trí ứng trước tiền lều 1.2tr, Bình ứng đồ nướng 850k.',
  'Ăn lẩu Haidilao tối qua hết 2.400.000₫ chia 5 người, Minh Trí ứng trước toàn bộ.',
  'Tiền cà phê sáng nay 185.000₫ Minh Trí trả, chia 3 người gồm Trí, Bình, Mai.',
];

export const AiCreateActivityModal: React.FC<AiCreateActivityModalProps> = ({
  isOpen,
  onClose,
  initialPrompt = '',
  initialGroupId = '',
  userName = 'Minh Trí',
  savedGroups,
  savedIdentities,
  onCreateActivity,
  onCreateGroupClick,
  onOpenOcrWithImage,
  onNotify,
}) => {
  const ownerName = userName.trim() || 'Minh Trí';
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedNames, setSelectedNames] = useState<string[]>([
    'Minh Trí',
    'Lê Bình',
    'Đỗ Mai',
    'Trần Hoàng',
    'An Nguyễn',
    'Lan Vũ',
  ]);
  const [customNames, setCustomNames] = useState<string[]>([]);
  const [newMemberInput, setNewMemberInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reviewActivity, setReviewActivity] = useState<Activity | null>(null);
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const receiptPreviews = useMemo(
    () => receiptFiles.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [receiptFiles]
  );

  useEffect(() => {
    return () => receiptPreviews.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [receiptPreviews]);

  useEffect(() => {
    if (isOpen && initialPrompt) {
      setPrompt(initialPrompt);
    }
  }, [isOpen, initialPrompt]);

  useEffect(() => {
    if (!isOpen) return;
    const grp = savedGroups.find((g) => g.id === selectedGroupId);
    if (grp) {
      setSelectedNames(Array.from(new Set([ownerName, ...grp.memberNames])));
    } else if (!selectedGroupId) {
      setSelectedNames([ownerName]);
    }
  }, [selectedGroupId, isOpen, savedGroups, ownerName]);

  useEffect(() => {
    if (!isOpen) {
      setReviewActivity(null);
      setReceiptFiles([]);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const allPoolNames = Array.from(
    new Set([
      ...selectedNames,
      ...customNames,
      ...savedIdentities.slice(0, 10).map((id) => id.name),
    ])
  );

  const filteredPool = allPoolNames.filter((name) => {
    if (!memberSearch.trim()) return true;
    const q = memberSearch.toLowerCase();
    const identity = savedIdentities.find((i) => i.name === name);
    return (
      name.toLowerCase().includes(q) ||
      (identity?.phone && identity.phone.toLowerCase().includes(q))
    );
  });

  const toggleMember = (name: string) => {
    if (name === ownerName) return;
    setSelectedNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const handleAddInlineMember = () => {
    const trimmed = newMemberInput.trim();
    if (!trimmed) return;
    if (!customNames.includes(trimmed)) {
      setCustomNames((prev) => [trimmed, ...prev]);
    }
    if (!selectedNames.includes(trimmed)) {
      setSelectedNames((prev) => [trimmed, ...prev]);
    }
    setNewMemberInput('');
    onNotify(`Đã thêm thành viên ${trimmed}`, 'person_add', 'success');
  };

  const handleServerVoiceToggle = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Trình duyệt không hỗ trợ ghi âm. Bạn có thể nhập mô tả bằng tay.', 'warning', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size > 0) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        try {
          const result = await paymatesApi.transcribe(new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
          if (result.transcript) setPrompt((prev) => (prev ? `${prev} ${result.transcript}` : result.transcript));
          onNotify('Đã chuyển voice thành văn bản.', 'check', 'success');
        } catch (error) {
          onNotify(error instanceof Error ? error.message : 'Không thể nhận diện voice.', 'error', 'error');
        }
      };
      recorder.start();
      setIsRecording(true);
      onNotify('Đang ghi âm. Bấm lại để kết thúc.', 'mic');
    } catch {
      onNotify('Không thể truy cập microphone.', 'error', 'error');
    }
  };

  const handleVoiceToggle = () => {
    if (isRecording) {
      setIsRecording(false);
      return;
    }

    // Try Web Speech API if available, otherwise sample Vietnamese transcript after recording wave
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const rec = new SpeechRec() as {
          lang: string;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
        };
        rec.lang = 'vi-VN';
        rec.interimResults = false;
        setIsRecording(true);
        onNotify('Đang lắng nghe giọng nói tiếng Việt...', 'mic');
        rec.onresult = (event) => {
          const text = event.results[0]?.[0]?.transcript;
          if (text) {
            setPrompt((prev) => (prev ? `${prev} ${text}` : text));
            onNotify('Đã nhận diện giọng nói thành văn bản!', 'check', 'success');
          }
        };
        rec.onerror = () => {
          setIsRecording(false);
          setPrompt(PROMPT_CHIPS[0]);
          onNotify('Đã chèn mẫu lệnh giọng nói tiếng Việt', 'mic');
        };
        rec.onend = () => setIsRecording(false);
        rec.start();
        return;
      } catch {
        setIsRecording(false);
      }
    }

    setIsRecording(true);
    onNotify('Đang nhận diện giọng nói tiếng Việt...', 'mic');
    setTimeout(() => {
      setIsRecording(false);
      setPrompt(PROMPT_CHIPS[0]);
      onNotify('AI đã chuyển giọng nói thành văn bản thành công!', 'check', 'success');
    }, 1200);
  };

  const handleSubmit = async () => {
    const finalPrompt = prompt.trim();
    const activityMemberNames = Array.from(new Set([ownerName, ...selectedNames]));
    if (!finalPrompt && receiptFiles.length === 0) {
      onNotify('Vui lòng nhập mô tả, ghi âm hoặc chọn ít nhất một hóa đơn.', 'info', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      const [data, uploadedReceipts] = await Promise.all([
        paymatesApi.parseActivity({ prompt: finalPrompt || 'Tạo hoạt động từ các hóa đơn đã tải lên.', groupId: selectedGroupId || undefined, selectedMemberNames: activityMemberNames }),
        Promise.all(receiptFiles.map(async (file) => {
          const draft = await paymatesApi.ocrReceipt(file);
          return {
            title: draft.title,
            merchantName: draft.merchantName,
            amount: draft.amount,
            payerName: '',
            participantNames: activityMemberNames,
            items: draft.items.map((item) => ({ name: item.name, amount: item.amount, participantNames: activityMemberNames })),
          };
        })),
      ]);
      if (!data) {
        // @ts-expect-error Defensive branch for malformed runtime responses.
        throw new Error(data.error || 'Không thể phân tích hoạt động với AI.');
      }

      const parsedMemberNames = (Array.isArray(data.members) && data.members.length > 0
        ? data.members.map((member) => member?.name || '')
        : activityMemberNames
      )
        .map((name) => name.trim())
        .filter(Boolean);
      const memberList = Array.from(new Set([ownerName, ...parsedMemberNames]));

      if (memberList.length === 0) {
        throw new Error('Vui lòng chọn ít nhất một thành viên hoặc nêu tên trong phần mô tả.');
      }
      const receiptSources = [
        ...(Array.isArray(data.receipts) ? data.receipts : []),
        ...uploadedReceipts,
      ];
      const invoicesRaw: Array<{
        title: string;
        amount: number;
        payerName: string;
        participantNames: string[];
        items: Array<{ name: string; amount: number; participantNames: string[] }>;
        note?: string;
       }> = receiptSources
           .filter((receipt) => typeof receipt?.title === 'string' && receipt.title.trim() && Number(receipt.amount) > 0)
           .map((receipt) => ({
             ...receipt,
             payerName: receipt.payerName || '',
             participantNames: receipt.participantNames || [],
             items: Array.isArray(receipt.items) ? receipt.items.filter((item) => item?.name && Number(item.amount) > 0) : [],
           }));

      const memberObjs = memberList.map((name, idx) => ({
        id: `m-${idx}-${name.toLowerCase().replace(/\s+/g, '-')}`,
        name,
        initials: getInitials(name),
        phone: savedIdentities.find((i) => i.name === name)?.phone || '0900 000 000',
        role: (idx === 0 ? 'organizer' : 'member') as 'organizer' | 'member',
        advancePaid: 0,
        shouldPay: 0,
        netBalance: 0,
        paidStatus: (idx === 0 ? 'organizer' : 'unpaid') as 'organizer' | 'unpaid',
      }));

      const invoices = invoicesRaw.map((inv, idx) => {
        const normalizedPayerName = (inv.payerName || '').trim().toLowerCase();
        const payer =
          memberObjs.find((m) => {
            const normalizedName = m.name.trim().toLowerCase();
            return normalizedPayerName === normalizedName ||
              normalizedPayerName.includes(normalizedName) ||
              normalizedName.includes(normalizedPayerName);
          }) ||
          memberObjs[0];
        if (!payer) {
          throw new Error(`Chưa xác định được người ứng tiền cho ${inv.title || 'hóa đơn'}.`);
        }
        const parts = memberObjs.filter((m) =>
          !inv.participantNames || inv.participantNames.length === 0
            ? true
            : inv.participantNames.some((pn) => m.name.toLowerCase().includes(pn.toLowerCase()))
        );
        const activeParts = parts.length > 0 ? parts : memberObjs;
        const amt = Math.max(1000, Math.round(Number(inv.amount) || 500000));
        const invoiceItems = inv.items.map((item, itemIndex) => {
          const itemParts = memberObjs.filter((member) =>
            !item.participantNames || item.participantNames.length === 0
              ? activeParts.includes(member)
              : item.participantNames.some((name) => member.name.toLowerCase().includes(name.toLowerCase()))
          );
          const itemParticipants = itemParts.length > 0 ? itemParts : activeParts;
          return {
            id: `ai-item-${Date.now()}-${idx}-${itemIndex}`,
            name: item.name.trim(),
            amount: Math.max(0, Math.round(Number(item.amount) || 0)),
            participantIds: itemParticipants.map((member) => member.id),
            icon: 'restaurant',
          };
        });
        const perPerson = Math.round(amt / Math.max(1, activeParts.length));

        payer.advancePaid += amt;
        if (invoiceItems.length > 0) {
          invoiceItems.forEach((item) => item.participantIds.forEach((participantId) => {
            const participant = memberObjs.find((member) => member.id === participantId);
            if (participant) participant.shouldPay += item.amount / Math.max(1, item.participantIds.length);
          }));
        } else {
          activeParts.forEach((p) => { p.shouldPay += perPerson; });
        }

        return {
          id: `ai-inv-${Date.now()}-${idx}`,
          code: `HĐ #${idx + 1}`,
          title: `HĐ #${idx + 1}: ${inv.title}`,
          merchantName: inv.title.toUpperCase(),
          timestamp: new Date().toLocaleString('vi-VN'),
          amount: amt,
          payerId: payer.id,
          payerName: payer.name,
          participantIds: activeParts.map((p) => p.id),
          perPersonNote: `${perPerson.toLocaleString('vi-VN')} ₫ / người`,
          status: (data.status === 'clarification' && idx === 0 ? 'clarification' : 'approved') as
            | 'approved'
            | 'clarification',
          icon: 'receipt_long',
          items: invoiceItems,
        };
      });

      let totalCost = 0;
      let needToRecover = 0;
      invoices.forEach((i) => {
        totalCost += i.amount;
      });
      memberObjs.forEach((m) => {
        m.netBalance = m.advancePaid - m.shouldPay;
        if (m.netBalance < 0) needToRecover += Math.abs(m.netBalance);
      });

      const grpName =
        data.groupName ||
        savedGroups.find((g) => g.id === selectedGroupId)?.name ||
        `Nhóm ${memberObjs.length} thành viên`;

      const status =
        data.status === 'clarification' || data.status === 'settlement' || data.status === 'active'
          ? data.status
          : 'active';

      const newActivity: Activity = {
        id: `act-${Date.now()}`,
        title: data.title || 'Hoạt động nhóm mới',
        groupName: `${grpName} (${memberObjs.length} thành viên)`,
        dateRange: data.dateRange || 'Hôm nay',
        organizerName: memberObjs[0]?.name || 'Minh Trí',
        organizerPhone: '0903 123 456',
        bankName: 'Techcombank',
        bankAccount: '19036888209888',
        bankHolder: 'NGUYEN MINH TRI',
        shareSlug: `/p/act-${Math.floor(1000 + Math.random() * 9000)}`,
        status,
        icon: data.icon || 'auto_awesome',
        totalCost,
        advancePaid: memberObjs[0]?.advancePaid || totalCost,
        needToRecover,
        collectedAmount: 0,
        settledCount: 1,
        totalMembers: memberObjs.length,
        progressPercent: Math.round((1 / Math.max(1, memberObjs.length)) * 100),
        aiNoticeTitle: data.summaryTitle || 'AI đã khởi tạo & phân bổ tự động',
        aiNoticeDesc:
          data.summaryDescription,
        
        members: memberObjs,
        invoices,
      };

      setReviewActivity(newActivity);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ AI.';
      onNotify(msg, 'error', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewActivity) return;
    setIsSubmitting(true);
    try {
      const saved = await onCreateActivity(reviewActivity);
      if (saved === false) return;
      onNotify(`Đã tạo hoạt động "${reviewActivity.title}" bằng AI!`, 'check_circle', 'success');
      setReviewActivity(null);
      setPrompt('');
      onClose();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Không thể lưu hoạt động.', 'error', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      id="create-activity-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-[#213145]/60 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto border border-[#e5eeff] relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#F0FDF9] via-white to-[#eff4ff] flex items-center justify-between border-b border-[#e5eeff]">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#00463b] text-white flex items-center justify-center shadow-sm shrink-0">
              <span className="material-symbols-outlined text-[24px]">auto_awesome</span>
            </div>
            <div className="flex flex-col">
              <h3 className="font-headline text-[18px] sm:text-[20px] text-[#0F172A] font-bold leading-tight">
                Tạo Hoạt Động Mới Với Trợ Lý AI
              </h3>
              <p className="text-[12px] text-[#545f73] mt-0.5 line-clamp-1">
                Nhập mô tả tự nhiên hoặc dùng giọng nói, AI tự động phân tích tên, khoản chi và thành viên.
              </p>
            </div>
          </div>
          <button
            aria-label="Đóng modal"
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg hover:bg-[#e5eeff] flex items-center justify-center text-[#545f73] hover:text-[#0F172A] transition-colors cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>

        <div className="p-4 sm:p-6 flex flex-col gap-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
          {reviewActivity ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-[#00463b]/20 bg-[#F0FDF9] p-4">
                <div className="flex items-start gap-3">
                  <span className="material-symbols-outlined text-[#00463b] text-[24px]">fact_check</span>
                  <div>
                    <h4 className="font-semibold text-[#0F172A]">Kiểm tra bản nháp trước khi lưu</h4>
                    <p className="mt-1 text-xs text-[#545f73]">AI chỉ đề xuất nội dung. Hoạt động chưa được lưu vào hệ thống.</p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-[#eff4ff] p-3"><div className="text-[11px] text-[#545f73]">Tên hoạt động</div><div className="mt-1 font-semibold text-sm truncate">{reviewActivity.title}</div></div>
                <div className="rounded-xl bg-[#eff4ff] p-3"><div className="text-[11px] text-[#545f73]">Thành viên</div><div className="mt-1 font-semibold text-sm">{reviewActivity.members.length}</div></div>
                <div className="rounded-xl bg-[#eff4ff] p-3"><div className="text-[11px] text-[#545f73]">Hóa đơn</div><div className="mt-1 font-semibold text-sm">{reviewActivity.invoices.length}</div></div>
                <div className="rounded-xl bg-[#eff4ff] p-3"><div className="text-[11px] text-[#545f73]">Tổng tiền</div><div className="mt-1 font-semibold text-sm">{formatVnd(reviewActivity.totalCost)}</div></div>
              </div>
              <section className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-semibold text-sm text-[#0F172A]">Thành viên tham gia</h4>
                <div className="mt-3 flex flex-wrap gap-2">
                  {reviewActivity.members.map((member) => <span key={member.id} className="rounded-full bg-[#F0FDF9] px-3 py-1.5 text-xs font-semibold text-[#00463b]">{member.name}</span>)}
                </div>
              </section>
              {reviewActivity.invoices.length > 0 && (
              <section className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-semibold text-sm text-[#0F172A]">Nội dung hóa đơn</h4>
                <div className="mt-3 divide-y divide-[#E2E8F0]">
                  {reviewActivity.invoices.map((invoice) => (
                    <div key={invoice.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0"><div className="font-semibold text-sm truncate">{invoice.title}</div><div className="mt-1 text-xs text-[#545f73]">Người ứng: {invoice.payerName} · Chia {invoice.participantIds.length} người</div></div>
                      {invoice.items.length > 0 && (
                  <ul className="flex w-full flex-col gap-1 text-[11px] leading-relaxed text-[#64748B]">
                    {invoice.items.map((item, itemIndex) => (
                      <li key={`${invoice.id}-item-${itemIndex}`} className="flex items-center justify-between gap-3 rounded-md bg-[#F8FAFC] px-2 py-1">
                        <span className="min-w-0 truncate">{item.name}</span>
                        <span className="shrink-0 font-mono-num font-semibold text-[#475569]">{formatVnd(item.amount)}</span>
                      </li>
                    ))}
                  </ul>
                      )}
                      <span className="self-end text-right font-mono-num text-sm font-bold text-[#00463b]">{formatVnd(invoice.amount)}</span>
                    </div>
                  ))}
                </div>
              </section>
              )}
              {reviewActivity.invoices.length > 0 && (reviewActivity.aiNoticeDesc || reviewActivity.status === 'clarification') && <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{reviewActivity.aiNoticeDesc || 'Một số nội dung cần được làm rõ trước khi quyết toán.'}</div>}
            </div>
          ) : (
          <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 7 cols: Natural language + Quick chips + Receipt attach */}
            <div className="lg:col-span-7 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="ai-activity-prompt"
                  className="font-semibold text-[13px] text-[#0F172A]"
                >
                  Mô tả hoạt động bằng lời nói hoặc văn bản
                </label>
                <button
                  type="button"
                  onClick={() => void handleServerVoiceToggle()}
                  className={`hidden ${
                    isRecording
                      ? 'bg-[#FFF1F2] text-[#E11D48]'
                      : 'bg-[#F0FDF9] text-[#00463b] hover:bg-[#a9f0df]/40'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">mic</span>
                  <span>{isRecording ? 'Đang nghe...' : 'Nói lệnh'}</span>
                </button>
              </div>

              <div className="relative">
              <textarea
                id="ai-activity-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ví dụ: Cuối tuần này đi cắm trại Ba Vì 2 ngày 1 đêm với An, Bình, Lan, Mai. Thu quỹ ban đầu mỗi người 500k, Trí ứng trước tiền lều 1.2tr..."
                className="w-full h-full p-3.5 pr-14 pb-12 bg-[#eff4ff] rounded-xl text-[#0F172A] text-[14px] focus:bg-white focus:ring-2 focus:ring-[#00463b]/20 border border-transparent focus:border-[#00463b]/30 transition-all placeholder:text-[#545f73]/70 leading-relaxed resize-none"
              />
              <button
                type="button"
                aria-label={isRecording ? 'Dừng ghi âm' : 'Ghi âm mô tả'}
                onClick={() => void handleServerVoiceToggle()}
                className={`absolute bottom-3 right-3 inline-flex size-9 items-center justify-center rounded-full transition-all cursor-pointer ${
                  isRecording
                    ? 'bg-[#E11D48] text-white shadow-lg shadow-[#E11D48]/30'
                    : 'bg-[#00463b] text-white hover:bg-[#006b5b] shadow-sm'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]">
                  {isRecording ? 'graphic_eq' : 'mic'}
                </span>
                {isRecording && <span className="absolute inset-0 rounded-full border-2 border-[#E11D48]/40 animate-ping" />}
              </button>
              </div>

              {/* Quick Receipt Upload */}
              <label className="p-3 rounded-xl border border-dashed border-[#bec9c5] hover:border-[#00463b] bg-white hover:bg-[#F0FDF9]/40 transition-all cursor-pointer flex items-center justify-between gap-2">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length > 0) setReceiptFiles(files);
                    e.currentTarget.value = '';
                  }}
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#F0FDF9] text-[#00463b] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]">receipt_long</span>
                  </div>
                  <div className="flex flex-col text-left">
                    <span className="font-semibold text-[13px] text-[#0F172A]">
                      Hóa đơn
                    </span>
                    <span className="text-[12px] text-[#545f73]">
                      AI trích xuất dữ liệu từ ảnh hóa đơn
                    </span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-[#e5eeff] text-[#0F172A] font-mono-num text-[11px] font-semibold whitespace-nowrap">
                  {receiptFiles.length > 0 ? `${receiptFiles.length} ảnh đã chọn` : 'Chọn ảnh'}
                </span>
              </label>
              {receiptFiles.length > 0 && (
                <div className="flex flex-col gap-2 rounded-lg bg-[#F0FDF9] p-2">
                  {receiptPreviews.map(({ file, url }) => (
                    <div key={`${file.name}-${file.lastModified}`} className="flex min-w-0 items-center gap-2 rounded-md bg-white px-2 py-1.5">
                      <img src={url} alt="" className="size-10 shrink-0 rounded-md border border-[#d7e7e2] object-cover" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#00463b]" title={file.name}>
                        {file.name}
                      </span>
                      <button
                        type="button"
                        aria-label={`Xóa ${file.name}`}
                        className="shrink-0 rounded-md px-1.5 py-1 text-xs font-semibold text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48]"
                        onClick={() => setReceiptFiles((files) => files.filter((item) => item !== file))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button type="button" className="hidden" onClick={() => setReceiptFiles([])}>
                    Xoá
                  </button>
                </div>
              )}
            </div>

            {/* Right 5 cols: Member checklist */}
            <div className="lg:col-span-5 flex flex-col gap-2.5 bg-[#eff4ff]/70 p-3.5 rounded-xl border border-[#e5eeff]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[13px] text-[#0F172A]">Thành viên tham gia</span>
                  <span
                    id="selected-members-count"
                    className="px-2 py-0.5 rounded-full bg-[#00463b] text-white font-mono-num text-[11px] font-bold"
                  >
                    {selectedNames.length}
                  </span>
                </div>                
              </div>             

              <div className="relative">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[#545f73] text-[16px]">
                  search
                </span>
                <input
                  id="member-search-box"
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Tìm tên hoặc SĐT..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white rounded-lg border border-[#bec9c5] text-[13px] text-[#0F172A] placeholder:text-[#545f73] focus:outline-none focus:border-[#00463b]"
                />
              </div>

              <div className="flex flex-col gap-1.5 max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
                {filteredPool.map((name) => {
                  const identity = savedIdentities.find((i) => i.name === name);
                  const checked = selectedNames.includes(name);
                  const isSelf = name === ownerName;
                  return (
                    <label
                      key={name}
                      className="flex items-center justify-between p-2 rounded-lg bg-white hover:bg-[#F0FDF9]/60 transition-colors cursor-pointer border border-transparent hover:border-[#00463b]/20"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMember(name)}
                          className="w-4 h-4 rounded text-[#00463b] focus:ring-[#00463b] border-[#bec9c5]"
                        />
                        <div
                          className={`w-7 h-7 rounded-full font-mono-num text-[10px] flex items-center justify-center font-bold shrink-0 ${
                            isSelf ? 'bg-[#00463b] text-white' : 'bg-[#dce9ff] text-[#00463b]'
                          }`}
                        >
                          {getInitials(name)}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-[13px] text-[#0F172A] leading-tight truncate">
                            {name}{' '}
                            {isSelf && <span className="text-[#545f73] text-[11px] font-normal">(Bạn)</span>}
                          </span>
                          <span className="font-mono-num text-[10px] text-[#545f73] truncate">
                            {isSelf
                              ? 'Trưởng nhóm • TCB 1903...'
                              : identity?.phone || 'Thành viên tự do'}
                          </span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          </>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 bg-[#eff4ff] flex flex-col sm:flex-row items-center justify-between gap-2.5 border-t border-[#e5eeff]">
          <span className="text-[12px] text-[#545f73]">
            
          </span>
          {reviewActivity ? (
            <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
              <button type="button" disabled={isSubmitting} onClick={() => setReviewActivity(null)} className="px-4 py-2.5 rounded-lg border border-[#bec9c5] bg-white text-[#0F172A] font-semibold text-[13px] disabled:opacity-60">
                Quay lại chỉnh sửa
              </button>
              <button type="button" disabled={isSubmitting} onClick={() => void handleConfirmReview()} className="px-5 py-2.5 rounded-lg bg-[#00463b] hover:bg-[#083E36] disabled:opacity-60 text-white font-semibold text-[13px] shadow-md flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px]">{isSubmitting ? 'progress_activity' : 'check_circle'}</span>
                {isSubmitting ? 'Đang lưu...' : 'Duyệt và lưu hoạt động'}
              </button>
            </div>
          ) : (
          <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
            
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSubmit}
              className="flex-1 sm:flex-initial px-5 py-2.5 rounded-lg bg-[#00463b] hover:bg-[#083E36] disabled:opacity-60 text-white font-semibold text-[13px] shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isSubmitting ? 'progress_activity' : 'auto_awesome'}
              </span>
              <span>
                {isSubmitting ? 'AI đang phân tích...' : 'Phân tích AI & Khởi tạo hoạt động'}
              </span>
            </button>
          </div>
          )}
        </div>
      </div>
    </div>
  );
};
