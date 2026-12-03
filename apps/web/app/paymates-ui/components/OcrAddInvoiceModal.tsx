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

  return <div className="fixed inset-0 z-50 modal-backdrop flex items-center justify-center p-3 sm:p-4" onClick={close}>
    <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto shadow-2xl" onClick={(event) => event.stopPropagation()}>
      <div className="bg-[#00463b] px-5 py-4 text-white flex items-center justify-between"><div><h3 className="font-bold text-lg">Thêm hóa đơn bằng AI</h3><p className="text-xs text-[#a9f0df]">{step === 'input' ? 'Bắt đầu bằng ảnh hoặc voice' : step === 'review' ? 'Kiểm tra dữ liệu AI nhận diện' : 'Chọn cách chia cho từng món'}</p></div><button type="button" onClick={close} className="p-2 hover:bg-white/15 rounded-lg"><span className="material-symbols-outlined">close</span></button></div>
      {step === 'input' && <div className="p-8 flex flex-col items-center gap-5 text-center"><div className="w-20 h-20 rounded-3xl bg-[#F0FDF9] text-[#00463b] flex items-center justify-center"><span className="material-symbols-outlined text-4xl">receipt_long</span></div><div><h4 className="text-xl font-bold text-[#0b1c30]">Bạn muốn thêm hóa đơn thế nào?</h4><p className="text-sm text-[#64748b] mt-1">Chọn ảnh hóa đơn hoặc mô tả bằng giọng nói. Item sẽ xuất hiện sau khi AI đọc xong.</p></div><div className="flex flex-col sm:flex-row gap-3"><input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void runOcr(file); }} /><button type="button" onClick={() => fileInputRef.current?.click()} disabled={isProcessing} className="px-5 py-3 rounded-xl bg-[#00463b] text-white font-semibold flex items-center gap-2 disabled:opacity-50"><span className="material-symbols-outlined">upload_file</span>Chọn ảnh hóa đơn</button><button type="button" onClick={() => void toggleRecording()} disabled={isProcessing} className={`px-5 py-3 rounded-xl border border-[#00463b] text-[#00463b] font-semibold flex items-center gap-2 disabled:opacity-50 ${isRecording ? 'bg-[#fee2e2] border-[#dc2626] text-[#dc2626]' : ''}`}><span className="material-symbols-outlined">mic</span>{isRecording ? 'Dừng ghi âm' : 'Mô tả bằng voice'}</button></div><label className="w-full max-w-lg text-left text-sm font-semibold">Mô tả hóa đơn<textarea className="mt-1 w-full rounded-lg border p-2" value={description} onChange={(event) => setDescription(event.target.value)} /></label><button type="button" disabled={isProcessing || !description.trim()} onClick={() => void parseDescription()} className="rounded-lg bg-[#00463b] px-4 py-2 text-white disabled:opacity-50">Đọc mô tả</button>{isProcessing && <p role="status" className="text-sm text-[#00463b]">AI đang xử lý…</p>}</div>}
      {step !== 'input' && <div className="p-5 grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-5"><div className="space-y-3">{imagePreview && <img src={imagePreview} alt="Ảnh hóa đơn" className="w-full max-h-72 object-cover rounded-xl border" />}<div className="rounded-xl bg-[#F8FAFC] p-4"><label className="text-xs font-semibold">Tên hóa đơn</label><input value={title} onChange={(event) => setTitle(event.target.value)} className="w-full mt-1 p-2 rounded-lg border" /><label className="text-xs font-semibold block mt-3">Cửa hàng</label><input value={merchantName} onChange={(event) => setMerchantName(event.target.value)} className="w-full mt-1 p-2 rounded-lg border" /><label className="text-xs font-semibold block mt-3">Người thanh toán</label><select value={payerId} onChange={(event) => setPayerId(event.target.value)} className="w-full mt-1 p-2 rounded-lg border">{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></div></div><div className="space-y-3"><div className="rounded-xl border p-4"><div className="flex items-center justify-between mb-3"><h4 className="font-bold">{step === 'review' ? 'Các món AI nhận diện' : 'Phân bổ từng món'}</h4>{step === 'review' && <button type="button" onClick={() => setStep('allocation')} className="px-3 py-2 rounded-lg bg-[#00463b] text-white text-sm">Tiếp tục chia</button>}</div>{items.map((item) => <div key={item.id} className="border-b last:border-0 py-3"><div className="flex justify-between gap-2"><input value={item.name} onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, name: event.target.value } : entry))} className="font-semibold flex-1 border-b border-transparent focus:border-[#00463b] outline-none" /><input type="number" value={item.amount} onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, amount: Number(event.target.value) } : entry))} className="w-28 text-right font-semibold border-b border-transparent focus:border-[#00463b] outline-none" /></div>{step === 'allocation' && <div className="flex flex-wrap gap-2 mt-2">{members.map((member) => <button type="button" key={member.id} onClick={() => toggleParticipant(item.id, member.id)} className={`px-2 py-1 rounded-full text-xs ${item.participantIds.includes(member.id) ? 'bg-[#00463b] text-white' : 'bg-slate-100 text-slate-500'}`}>{member.name}</button>)}</div>}</div>)}</div>{step === 'allocation' && <><div className="rounded-xl bg-[#F0FDF9] p-3"><div className="flex gap-2"><button type="button" onClick={applyEqualSplit} className="px-3 py-2 rounded-lg bg-white text-sm border">Chia đều</button><input value={splitInstruction} onChange={(event) => setSplitInstruction(event.target.value)} placeholder="VD: Lan không uống bia..." className="flex-1 p-2 rounded-lg border" /><button type="button" onClick={() => void handleAiSplit()} disabled={isProcessing} className="px-3 py-2 rounded-lg bg-[#00463b] text-white text-sm">AI chia</button></div></div><div className="flex justify-between items-center border-t pt-4"><strong>Tổng: {formatVnd(total)}</strong><div className="flex gap-2"><button type="button" onClick={() => void save(true)} disabled={isSaving} className="px-3 py-2 rounded-lg border text-sm">Lưu nháp</button><button type="button" onClick={() => void save(false)} disabled={isProcessing || isSaving} className="px-4 py-2 rounded-lg bg-[#00463b] text-white text-sm">{isSaving ? 'Đang lưu…' : 'Lưu hóa đơn'}</button></div></div></>}</div></div>}
      <style>{`div[class*="rounded-xl border p-4"] > div[class*="items-center justify-between"] > button, div[class*="rounded-xl bg-[#F0FDF9] p-3"] { display: none; }`}</style>
      {step === 'allocation' && <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F0FDF9] p-4">
        <label className="text-sm font-semibold text-[#0b1c30]">Mô tả cách chia custom</label>
        <div className="mt-2 flex items-center gap-2">
          <input value={splitInstruction} onChange={(event) => setSplitInstruction(event.target.value)} placeholder="Ví dụ: Lan không uống bia, Minh trả tiền món lẩu..." className="min-w-0 flex-1 rounded-lg border border-[#bec9c5] bg-white p-2.5 text-sm" />
          <button type="button" onClick={() => void toggleSplitRecording()} disabled={isProcessing} aria-label={isSplitRecording ? 'Dừng ghi âm' : 'Nhập mô tả bằng voice'} className={`inline-flex size-10 shrink-0 items-center justify-center rounded-full ${isSplitRecording ? 'bg-[#E11D48] text-white' : 'bg-[#00463b] text-white'} disabled:opacity-50`}>
            <span className="material-symbols-outlined">{isSplitRecording ? 'graphic_eq' : 'mic'}</span>
          </button>
          <button type="button" onClick={() => void handleAiSplit()} disabled={isProcessing || !splitInstruction.trim()} className="rounded-lg bg-[#00463b] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">AI chia</button>
        </div>
      </div>}
      {step === 'review' && <div className="sticky bottom-0 mt-4 flex flex-col gap-3 border-t bg-white px-5 py-4">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-[#0b1c30]">Cách chia hóa đơn</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => { setSplitMode('equal'); applyEqualSplit(); }} className={`rounded-lg border-2 p-3 text-left ${splitMode === 'equal' ? 'border-[#00463b] bg-[#F0FDF9]' : 'border-[#E2E8F0]'}`}>
              <span className="block text-sm font-semibold text-[#00463b]">Chia đều</span>
              <span className="mt-1 block text-xs text-[#64748B]">Tất cả thành viên cùng chia mỗi item.</span>
            </button>
            <button type="button" onClick={() => setSplitMode('custom')} className={`rounded-lg border-2 p-3 text-left ${splitMode === 'custom' ? 'border-[#00463b] bg-[#F0FDF9]' : 'border-[#E2E8F0]'}`}>
              <span className="block text-sm font-semibold text-[#0b1c30]">Chia custom</span>
              <span className="mt-1 block text-xs text-[#64748B]">Mô tả hoặc dùng voice để AI chia theo yêu cầu.</span>
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <strong className="text-sm text-[#0b1c30]">Tổng: {formatVnd(total)}</strong>
          {splitMode === 'custom' ? <button type="button" onClick={() => setStep('allocation')} className="ml-auto rounded-lg bg-[#00463b] px-4 py-2.5 text-sm font-semibold text-white shadow-sm">Tiếp tục chia</button> : <button type="button" onClick={() => void save(false)} disabled={isProcessing || isSaving} className="ml-auto rounded-lg bg-[#00463b] px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-50">{isSaving ? 'Đang lưu…' : 'Lưu hóa đơn'}</button>}
        </div>
      </div>}
    </div>
  </div>;
};
