import React, { useEffect, useRef, useState } from 'react';
import { Invoice, InvoiceItem, MemberSettlement } from '../types';
import { formatNumberVnd, formatVnd } from '../data/seedData';
import { paymatesApi } from '../api';
import type { AiInvoiceDraft } from '../agent/activityDraft';

interface OcrAddInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: MemberSettlement[];
  initialFile?: File | null;
  initialText?: string;
  nextCodeNumber: number;
  onSaveInvoice: (invoice: Invoice, isDraft?: boolean) => Promise<boolean>;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
  onDraftReady?: (draft: Omit<AiInvoiceDraft, 'activityId' | 'version'>) => void;
}

interface EditableItem { id: string; name: string; amount: number; participantIds: string[]; }

const icons = {
  close: 'm6 6 12 12M18 6 6 18',
  receipt: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 6h6m-6 4h6m-6 4h3',
  upload: 'M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4',
  mic: 'M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 0 3-3v-7.5a3 3 0 0 0-6 0v7.5a3 3 0 0 0 3 3Z',
  stop: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5h5v5h-5z',
  wave: 'M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4',
  check: 'm5 12 4 4L19 6',
  chevron: 'm9 5 7 7-7 7',
};

function BillIcon({ name, className = 'size-5' }: { name: keyof typeof icons; className?: string }) {
  return <svg aria-hidden="true" className={className + ' shrink-0'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

const fieldClass = 'min-h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus-visible:border-primary-container focus-visible:bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-container';
const cardClass = 'rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4';
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50';
const primaryButton = buttonClass + ' bg-primary-container text-white shadow-sm hover:bg-emerald-deep';
const secondaryButton = buttonClass + ' border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100';

export const OcrAddInvoiceModal: React.FC<OcrAddInvoiceModalProps> = ({ isOpen, onClose, members, initialFile, initialText = '', nextCodeNumber, onSaveInvoice, onNotify, onDraftReady }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [step, setStep] = useState<'input' | 'review' | 'allocation'>('input');
  const [title, setTitle] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [receiptCode, setReceiptCode] = useState('');
  const [timestamp, setTimestamp] = useState('');
  const [payerId, setPayerId] = useState(members[0]?.id || '');
  const [items, setItems] = useState<EditableItem[]>([]);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [splitInstruction, setSplitInstruction] = useState('');
  const [splitMode, setSplitMode] = useState<'equal' | 'custom'>('equal');
  const [isSplitRecording, setIsSplitRecording] = useState(false);
  const [description, setDescription] = useState(initialText);
  const [isSaving, setIsSaving] = useState(false);
  const inFlightSave = useRef(false);

  useEffect(() => {
    if (isOpen) setDescription(initialText);
  }, [isOpen, initialText]);

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  useEffect(() => {
    if (!isOpen) return;
    setPayerId((prev) => members.some((member) => member.id === prev) ? prev : members[0]?.id || '');
    if (initialFile) void runOcr(initialFile);
  }, [isOpen, initialFile]);

  if (!isOpen) return null;

  const reset = () => {
    setStep('input'); setTitle(''); setMerchantName(''); setReceiptCode(''); setTimestamp(''); setItems([]); setImagePreview(null); setSplitInstruction(''); setSplitMode('equal'); setIsSplitRecording(false); setIsProcessing(false);
  };
  const close = () => { if (inFlightSave.current) return; streamRef.current?.getTracks().forEach((track) => track.stop()); reset(); onClose(); };
  const total = items.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const allMemberIds = members.map((member) => member.id);

  const applyDraft = (draft: { title: string; merchantName?: string | null; code?: string | null; purchasedAt?: string | null; items: Array<{ name: string; amount: number }> }, source: 'image' | 'voice') => {
    const nextItems = draft.items.map((item, index) => ({ id: `ocr-${Date.now()}-${index}`, name: item.name, amount: Math.max(0, Math.round(item.amount)), participantIds: [...allMemberIds] }));
    setTitle(draft.title || 'Hóa đơn mới');
    setMerchantName(draft.merchantName || '');
    setReceiptCode(draft.code || `HD #${nextCodeNumber}`);
    setTimestamp(draft.purchasedAt || new Date().toLocaleString('vi-VN'));
    setItems(nextItems);
    setStep('review');
    onDraftReady?.({ title: draft.title || 'Hóa đơn mới', merchantName: draft.merchantName || '', amount: nextItems.reduce((sum, item) => sum + item.amount, 0), payerId: payerId || members[0]?.id || '', participantIds: allMemberIds, items: nextItems.map(({ name, amount, participantIds }) => ({ name, amount, participantIds })), source });
  };

  const runOcr = async (file: File) => {
    if (!file.type.startsWith('image/')) { onNotify('Vui lòng chọn file ảnh hóa đơn.', 'error', 'error'); return; }
    setImagePreview(URL.createObjectURL(file)); setIsProcessing(true); onNotify('AI đang đọc hóa đơn...', 'document_scanner');
    try { applyDraft(await paymatesApi.ocrReceipt(file), 'image'); onNotify('Đã đọc hóa đơn thành công.', 'check_circle', 'success'); }
    catch (error) { onNotify(error instanceof Error ? error.message : 'Không thể đọc hóa đơn.', 'error', 'error'); }
    finally { setIsProcessing(false); }
  };

  const parseDescription = async () => {
    if (!description.trim()) return;
    setIsProcessing(true);
    try { applyDraft(await paymatesApi.parseReceiptText(description.trim()), 'voice'); }
    catch (error) { onNotify(error instanceof Error ? error.message : 'Không thể đọc mô tả.', 'error', 'error'); }
    finally { setIsProcessing(false); }
  };

  const toggleRecording = async () => {
    if (isRecording && recorderRef.current) { recorderRef.current.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onNotify('Trình duyệt không hỗ trợ ghi âm.', 'warning', 'error'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream); recorderRef.current = recorder; streamRef.current = stream; chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop()); setIsRecording(false); setIsProcessing(true);
        try {
          const transcript = await paymatesApi.transcribe(chunksRef.current, recorder.mimeType);
          setDescription(transcript.transcript);
          applyDraft(await paymatesApi.parseReceiptText(transcript.transcript), 'voice');
          onNotify('Đã chuyển voice thành hóa đơn nháp.', 'check_circle', 'success');
        } catch (error) { onNotify(error instanceof Error ? error.message : 'Không thể phân tích voice.', 'error', 'error'); }
        finally { setIsProcessing(false); }
      };
      recorder.start(); setIsRecording(true); onNotify('Đang ghi âm mô tả hóa đơn. Bấm lại để kết thúc.', 'mic');
    } catch { onNotify('Không thể truy cập microphone.', 'error', 'error'); }
  };

  const toggleParticipant = (itemId: string, memberId: string) => setItems((current) => current.map((item) => item.id !== itemId ? item : { ...item, participantIds: item.participantIds.includes(memberId) ? item.participantIds.filter((id) => id !== memberId) : [...item.participantIds, memberId] }));
  const applyEqualSplit = () => setItems((current) => current.map((item) => ({ ...item, participantIds: [...allMemberIds] })));
  const handleAiSplit = async () => {
    if (!splitInstruction.trim()) return;
    setIsProcessing(true);
    try {
      const result = await paymatesApi.splitItems({ instruction: splitInstruction, items, members: members.map(({ id, name }) => ({ id, name })) });
      const allocations = new Map(result.allocations.map((allocation) => [allocation.itemId, allocation.participantIds.filter((id) => allMemberIds.includes(id))]));
      setItems((current) => current.map((item) => allocations.has(item.id) ? { ...item, participantIds: allocations.get(item.id) || item.participantIds } : item));
      onNotify('Đã áp dụng cách chia bằng AI.', 'check_circle', 'success');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Không thể chia món bằng AI.', 'error', 'error'); }
    finally { setIsProcessing(false); }
  };

  const toggleSplitRecording = async () => {
    if (isSplitRecording && recorderRef.current) { recorderRef.current.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onNotify('Trình duyệt không hỗ trợ ghi âm.', 'warning', 'error'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder; streamRef.current = stream; chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop()); setIsSplitRecording(false); setIsProcessing(true);
        try {
          const result = await paymatesApi.transcribe(chunksRef.current, recorder.mimeType);
          setSplitInstruction((current) => current ? `${current} ${result.transcript}` : result.transcript);
          onNotify('Đã chuyển voice thành mô tả cách chia.', 'check_circle', 'success');
        } catch (error) { onNotify(error instanceof Error ? error.message : 'Không thể nhận diện voice.', 'error', 'error'); }
        finally { setIsProcessing(false); }
      };
      recorder.start(); setIsSplitRecording(true); onNotify('Đang ghi âm cách chia. Bấm lại để kết thúc.', 'mic');
    } catch { onNotify('Không thể truy cập microphone.', 'error', 'error'); }
  };

  const save = async (isDraft: boolean) => {
    if (inFlightSave.current) return;
    const payer = members.find((member) => member.id === payerId) || members[0];
    if (!payer || !title.trim() || total <= 0 || items.some((item) => item.participantIds.length === 0)) { onNotify('Vui lòng hoàn thiện tên, số tiền và người tham gia cho từng món.', 'warning', 'error'); return; }
    const participants = Array.from(new Set(items.flatMap((item) => item.participantIds)));
    const invoiceItems: InvoiceItem[] = items.map((item) => ({ id: item.id, name: item.name, amount: item.amount, participantIds: item.participantIds, icon: 'restaurant' }));
    inFlightSave.current = true;
    setIsSaving(true);
    let saved = false;
    try {
      saved = await onSaveInvoice({ id: `invoice-draft-${Date.now()}`, code: receiptCode || `HD #${nextCodeNumber}`, title: title.trim(), merchantName, timestamp, amount: total, payerId: payer.id, payerName: payer.name, participantIds: participants, perPersonNote: `${formatNumberVnd(Math.round(total / Math.max(1, participants.length)))} / người`, status: isDraft ? 'clarification' : 'approved', icon: 'receipt_long', items: invoiceItems }, isDraft);
    } finally {
      inFlightSave.current = false;
      setIsSaving(false);
    }
    if (saved) close();
  };

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 pb-20 sm:p-5" onClick={close}>
      <div role="dialog" aria-modal="true" aria-labelledby="ai-bill-modal-title"
        className={'flex max-h-[calc(100dvh_-_5.5rem)] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[92dvh] ' +
          (step === 'input' ? 'max-w-xl' : 'max-w-5xl')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-start gap-3 bg-emerald-deep px-4 py-3.5 text-white sm:items-center sm:px-6 sm:py-4">
          <div className="size-10 shrink-0 overflow-hidden rounded-xl border border-white/25 bg-primary-container">
            <img src="/assets/agent/smile.jpg" alt="PayMates" className="size-full object-cover" />
          </div>
          <div className="min-w-0 flex-1 pt-0.5 sm:pt-0">
            <h2 id="ai-bill-modal-title" className="text-lg leading-tight font-bold sm:text-xl">Thêm hóa đơn mới bằng AI</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-emerald-100">
              {step === 'input' ? 'Bắt đầu bằng ảnh hóa đơn hoặc giọng nói.'
                : step === 'review' ? 'Kiểm tra thông tin AI đã bóc tách và chọn cách chia.'
                  : 'Điều chỉnh người tham gia cho từng món.'}
            </p>
          </div>
          <button type="button" aria-label="Đóng hộp thoại" onClick={close}
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 text-white hover:bg-white/20">
            <BillIcon name="close" />
          </button>
        </header>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface p-3.5 sm:p-6">
          {step === 'input' ? (
            <section aria-label="Nguồn hóa đơn" className={cardClass + ' space-y-4'}>
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void runOcr(file);
              }} />
              <div className="grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isProcessing}
                  className="flex min-h-20 items-center gap-3 rounded-xl border border-primary-container/20 bg-emerald-surface px-3.5 py-3 text-left text-sm font-bold text-primary-container hover:border-primary-container/40 disabled:opacity-50">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-container text-white"><BillIcon name="upload" /></span>
                  Chọn ảnh hóa đơn
                </button>
                <button type="button" onClick={() => void toggleRecording()} disabled={isProcessing} aria-pressed={isRecording}
                  className={'flex min-h-20 items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-sm font-bold disabled:opacity-50 ' +
                    (isRecording ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-primary-container/30')}>
                  <span className={'grid size-9 shrink-0 place-items-center rounded-lg ' +
                    (isRecording ? 'bg-rose-700 text-white' : 'bg-white text-primary-container')}>
                    <BillIcon name={isRecording ? 'stop' : 'mic'} />
                  </span>
                  {isRecording ? 'Dừng ghi âm' : 'Mô tả bằng giọng nói'}
                </button>
              </div>
              <label className="w-full max-w-lg text-left text-sm font-semibold">Mô tả hóa đơn
                <textarea className={fieldClass} value={description} onChange={(event) => setDescription(event.target.value)} />
              </label>
              <button type="button" className={secondaryButton} disabled={isRecording || isProcessing || !description.trim()} onClick={() => void parseDescription()}>Đọc mô tả</button>
              {isProcessing && <p role="status" className="text-sm font-medium text-primary-container">AI đang xử lý hóa đơn…</p>}
            </section>
          ) : (
            <div className="grid min-w-0 items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="min-w-0 space-y-4 sm:space-y-5">
                <section aria-label="Phiếu hóa đơn" className={cardClass + ' space-y-3'}>
                  <span className="inline-block rounded-full bg-emerald-surface px-2.5 py-1 font-mono-num text-[11px] font-semibold text-primary-container">
                    {receiptCode || 'HD #' + nextCodeNumber}
                  </span>
                  <div className="flex min-w-0 items-center gap-3.5 rounded-xl bg-slate-50 p-3">
                    {imagePreview ? (
                      <img src={imagePreview} alt="Ảnh hóa đơn" className="h-24 w-20 shrink-0 rounded-lg border border-slate-200 bg-white object-contain" />
                    ) : (
                      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-emerald-surface text-primary-container">
                        <BillIcon name="receipt" className="size-6" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold wrap-break-word text-slate-900">{merchantName || title}</p>
                      {timestamp && <p className="mt-1 text-xs wrap-break-word text-slate-600">{timestamp}</p>}
                    </div>
                  </div>
                </section>

                <section aria-label="Thông tin hóa đơn" className={cardClass + ' space-y-3.5'}>
                  <label htmlFor="bill-name" className="block space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>Tên hóa đơn</span>
                    <input id="bill-name" value={title} onChange={(event) => setTitle(event.target.value)} className={fieldClass} />
                  </label>
                  <label htmlFor="bill-store" className="block space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>Cửa hàng</span>
                    <input id="bill-store" value={merchantName} onChange={(event) => setMerchantName(event.target.value)} className={fieldClass} />
                  </label>
                  <label htmlFor="bill-payer" className="block space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>Người thanh toán</span>
                    <select id="bill-payer" value={payerId} onChange={(event) => setPayerId(event.target.value)} className={fieldClass}>
                      {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                  </label>
                </section>
              </div>

              <div className="min-w-0 space-y-4 sm:space-y-5">
                {step === 'review' && (
                  <section aria-labelledby="bill-split-mode" className={cardClass + ' space-y-3'}>
                    <h3 id="bill-split-mode" className="text-base font-bold">Cách chia hóa đơn</h3>
                    <div role="group" aria-labelledby="bill-split-mode" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                      <button type="button" aria-pressed={splitMode === 'equal'} onClick={() => { setSplitMode('equal'); applyEqualSplit(); }}
                        className={'min-h-10 rounded-lg px-2.5 py-2 text-sm font-semibold ' +
                          (splitMode === 'equal' ? 'bg-primary-container text-white shadow-sm' : 'text-slate-700 hover:bg-white')}>
                        Chia đều
                      </button>
                      <button type="button" aria-pressed={splitMode === 'custom'} onClick={() => setSplitMode('custom')}
                        className={'min-h-10 rounded-lg px-2.5 py-2 text-sm font-semibold ' +
                          (splitMode === 'custom' ? 'bg-primary-container text-white shadow-sm' : 'text-slate-700 hover:bg-white')}>
                        Chia từng món
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">
                      {splitMode === 'equal' ? 'Tất cả thành viên cùng chia mỗi món.' : 'Chọn người tham gia hoặc dùng AI để phân bổ từng món.'}
                    </p>
                  </section>
                )}

                {step === 'allocation' && (
                  <section aria-labelledby="bill-ai-split" className="space-y-3 rounded-xl border border-primary-container/25 bg-emerald-surface p-3.5 sm:p-4">
                    <h3 id="bill-ai-split" className="flex items-center gap-2 text-base font-bold text-primary">
                      <BillIcon name="wave" /> Chia hóa đơn bằng AI
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <input id="ai-command-input" aria-label="Mô tả cách chia hóa đơn" value={splitInstruction}
                        onChange={(event) => setSplitInstruction(event.target.value)}
                        placeholder="Ví dụ: Lan không uống bia, Minh trả tiền món lẩu..." className={fieldClass + ' bg-white'} />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => void toggleSplitRecording()} disabled={isProcessing} aria-pressed={isSplitRecording}
                          aria-label={isSplitRecording ? 'Dừng ghi âm' : 'Ghi âm cách chia'}
                          className={'grid size-11 shrink-0 place-items-center rounded-lg text-white disabled:opacity-50 ' +
                            (isSplitRecording ? 'bg-rose-700 hover:bg-rose-800' : 'bg-primary-container hover:bg-emerald-deep')}>
                          <BillIcon name={isSplitRecording ? 'stop' : 'mic'} />
                        </button>
                        <button type="button" onClick={() => void handleAiSplit()} disabled={isProcessing || !splitInstruction.trim()}
                          className={primaryButton + ' flex-1 sm:flex-none'}>
                          AI chia
                        </button>
                      </div>
                    </div>
                    {isSplitRecording && <p role="status" className="text-xs font-semibold text-rose-700">Đang ghi âm cách chia…</p>}
                    {isProcessing && <p role="status" className="text-xs font-semibold text-primary-container">AI đang xử lý…</p>}
                  </section>
                )}

                <section aria-labelledby="bill-items" className={cardClass + ' space-y-3.5'}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 id="bill-items" className="text-base font-bold">{step === 'review' ? 'Các món AI nhận diện' : 'Phân bổ từng món'}</h3>
                      {step === 'allocation' && <p className="mt-0.5 text-xs text-slate-600">Bấm vào tên để bật hoặc tắt người tham gia.</p>}
                    </div>
                    <span className="rounded-full bg-emerald-surface px-2.5 py-1 text-xs font-semibold tabular-nums text-primary-container">
                      {items.length} món
                    </span>
                  </div>
                  {items.length === 0 && <p className="text-sm text-slate-600">Chưa có món nào trong hóa đơn.</p>}
                  <div className="space-y-2.5">
                    {items.map((item, index) => (
                      <div key={item.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:p-3">
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(5rem,7.5rem)] items-center gap-2">
                          <input aria-label={'Tên món ' + (index + 1)} value={item.name}
                            onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, name: event.target.value } : entry))}
                            className={fieldClass + ' bg-white font-semibold'} />
                          <div className="relative min-w-0">
                            <input aria-label={'Số tiền món ' + (index + 1)} type="number" value={item.amount}
                              onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, amount: Number(event.target.value) } : entry))}
                              className={fieldClass + ' bg-white pr-7 text-right font-semibold tabular-nums'} />
                            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-slate-500">₫</span>
                          </div>
                        </div>
                        {step === 'allocation' && (
                          <div role="group" aria-label={'Người tham gia chia món ' + (index + 1)} className="flex flex-wrap gap-1.5">
                            {members.map((member) => {
                              const selected = item.participantIds.includes(member.id);
                              return <button type="button" key={member.id} aria-pressed={selected} onClick={() => toggleParticipant(item.id, member.id)}
                                className={'inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-xs font-semibold wrap-anywhere transition-colors ' +
                                  (selected ? 'border-primary-container bg-primary-container text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-primary-container/40')}>
                                {selected && <BillIcon name="check" className="size-3.5" />}
                                {member.name}
                              </button>;
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>

        {step !== 'input' && (
          <footer className="flex shrink-0 flex-col justify-between gap-2.5 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
            <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-slate-600">
              Tổng hóa đơn <strong className="font-mono-num text-lg text-slate-900">{formatVnd(total)}</strong>
            </p>
            {step === 'review' ? (
              splitMode === 'custom' ? (
                <button type="button" onClick={() => setStep('allocation')} className={primaryButton}>
                  Tiếp tục chia <BillIcon name="chevron" className="size-4" />
                </button>
              ) : (
                <button type="button" onClick={() => save(false)} disabled={isProcessing || isSaving} className={primaryButton}>
                  <BillIcon name="check" className="size-4" /> Lưu hóa đơn
                </button>
              )
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <button type="button" onClick={() => save(true)} disabled={isSaving} className={secondaryButton}>Lưu nháp</button>
                <button type="button" onClick={() => save(false)} disabled={isProcessing || isSaving} className={primaryButton}>
                  <BillIcon name="check" className="size-4" /> Lưu hóa đơn
                </button>
              </div>
            )}
          </footer>
        )}
      </div>
    </div>
  );
};
