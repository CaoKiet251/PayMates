import { useEffect, useState } from 'react';
import type { ReceiptDraftLine, ReceiptDraftPatch, ReceiptDraftSnapshot } from '../api';
import { formatVnd } from '../data/seedData';
import type { ReceiptShare } from '../types';
import { fixedShareTotal, lineShares } from '../invoice-allocation';

export type ReceiptComposerActivity = {
  id: string; title: string; status: string;
  members: { id: string; name: string; active?: boolean }[];
};

export type ReceiptDraft = ReceiptDraftSnapshot & {
  merchantName?: string; purchasedAt?: string; warnings: string[];
  file?: File; uploadId?: string; shareImagePublicly: boolean; derivedTotal?: boolean;
};

export function newReceiptDraft(activityId: string | null): ReceiptDraft {
  return {
    draftId: crypto.randomUUID(), revision: 0, activityId, title: '', amount: null,
    payerId: null, items: [], participantIds: [], warnings: [], shareImagePublicly: true,
  };
}

export function draftActivities(activities: ReceiptComposerActivity[]) {
  return activities.filter(({ status }) => status !== 'settlement' && status !== 'completed');
}

export function updateReceiptDraft(draft: ReceiptDraft, patch: Partial<ReceiptDraft>) {
  const next = { ...draft, ...patch, amount: patch.amount === undefined ? draft.amount : patch.amount, revision: draft.revision + 1 };
  if (patch.amount === undefined && (next.amount === null || draft.derivedTotal)) {
    const sum = next.items.length ? next.items.reduce((total, item) => total + item.amount, 0)
      : next.shares?.length ? fixedShareTotal(next.shares) : null;
    return { ...next, amount: sum, derivedTotal: sum !== null };
  }
  return { ...next, derivedTotal: false };
}

export function patchReceipt(draft: ReceiptDraft, patch: ReceiptDraftPatch, activity?: ReceiptComposerActivity) {
  if (patch.draftId && (patch.draftId !== draft.draftId || patch.baseRevision !== draft.revision)) return draft;
  const allowed = new Set(activity?.members.filter(({ active }) => active !== false).map(({ id }) => id));
  const check = (ids?: string[]) => !ids || ids.every((id) => allowed.has(id));
  const idsFor = (split: { participantIds?: string[]; shares?: ReceiptShare[] }) =>
    split.participantIds ?? split.shares?.map(({ personId }) => personId);
  const globalIds = idsFor(patch);
  const allocations = new Map(patch.itemAllocations?.map((change) => [change.itemId, { ...change, participantIds: idsFor(change) }]));
  const mixed = (draft.items.length || patch.items?.length) && patch.shares;
  if (mixed || (patch.payerId && !allowed.has(patch.payerId)) || !check(globalIds) ||
      patch.items?.some((item) => !check(idsFor(item))) ||
      [...allocations].some(([id, split]) => !draft.items.some((item) => item.id === id) || !check(split.participantIds)) ||
      draft.items.length + (patch.items?.length ?? 0) > 100) return draft;
  const participants = globalIds ? [...new Set(globalIds)] : draft.participantIds;
  const items = draft.items.map((item) => {
    const change = allocations.get(item.id);
    const selected = change?.participantIds ?? globalIds;
    return selected ? { ...item, participantIds: [...new Set(selected)], shares: change?.shares } : item;
  });
  for (const item of patch.items ?? []) {
    items.push({ ...item, id: crypto.randomUUID(), participantIds: [...new Set(idsFor(item) ?? participants)] });
  }
  if (items.length && draft.shares && !globalIds) return draft;
  return updateReceiptDraft(draft, {
    title: patch.title ?? draft.title, amount: patch.amount ?? undefined, payerId: patch.payerId ?? draft.payerId,
    participantIds: participants, shares: items.length || globalIds ? patch.shares : draft.shares, items,
  });
}

export function receiptBlocker(draft: ReceiptDraft, activity?: ReceiptComposerActivity) {
  if (!activity) return 'Chọn hoạt động để ghi hóa đơn.';
  if (!draft.title.trim() || draft.title.length > 160) return 'Nhập tên hóa đơn.';
  if (!Number.isInteger(draft.amount) || !draft.amount || draft.amount < 0 || draft.amount > 2_147_483_647) return 'Nhập tổng tiền hợp lệ.';
  const members = new Set(activity.members.filter(({ active }) => active !== false).map(({ id }) => id));
  if (!draft.payerId || !members.has(draft.payerId)) return 'Chọn người đã trả.';
  const valid = (ids: string[]) => ids.length > 0 && ids.every((id) => members.has(id));

  function checkFixed(amount: number, ids: string[], shares?: ReceiptShare[]) {
    if (!shares) return undefined;
    if (new Set(shares.map(({ personId }) => personId)).size !== ids.length || shares.length !== ids.length ||
      shares.some(({ personId, amount }) => !ids.includes(personId) || !Number.isInteger(amount) || amount < 0 || amount > 2_147_483_647)) {
      return 'Điền số tiền cho từng người đã chọn';
    }
    const remaining = amount - fixedShareTotal(shares);
    return remaining ? `Phần chia ${remaining > 0 ? 'còn thiếu' : 'vượt'} ${formatVnd(Math.abs(remaining))}` : undefined;
  }

  if (!draft.items.length) return valid(draft.participantIds)
    ? checkFixed(draft.amount, draft.participantIds, draft.shares) : 'Chọn người chia.';
  if (draft.shares) return 'Chọn chia theo tổng hóa đơn hoặc theo từng món.';
  for (const item of draft.items) {
    if (!item.name.trim() || !Number.isInteger(item.amount) || item.amount < 0 || item.amount > 2_147_483_647 || !valid(item.participantIds)) {
      return 'Kiểm tra tên, tiền và người chia của từng món.';
    }
    const blocker = checkFixed(item.amount, item.participantIds, item.shares);
    if (blocker) return `${item.name} · ${blocker}.`;
  }
  const difference = draft.amount - draft.items.reduce((total, item) => total + item.amount, 0);
  if (difference) return `Tổng các món lệch ${formatVnd(Math.abs(difference))} so với tổng hóa đơn.`;
}

function summarizeShares(draft: ReceiptDraft) {
  const totals = new Map<string, number>();
  const lines = draft.items.length ? draft.items : [{ amount: draft.amount ?? 0, participantIds: draft.participantIds, shares: draft.shares }];
  for (const line of lines) {
    for (const { personId, amount } of lineShares(line.amount, line.participantIds, line.shares)) {
      totals.set(personId, (totals.get(personId) ?? 0) + amount);
    }
  }
  return totals;
}

const inputClass = 'min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5';
const buttonClass = 'rounded-lg bg-[#e4f3ee] px-2 py-1.5 text-[#005344]';
const parseAmount = (value: string) => /^\d+$/.test(value) ? Number(value) : null;

function ReceiptWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return <div className="space-y-1 text-amber-900">
    <p className="font-semibold">Một số điểm khuyết của hóa đơn:</p>
    <ul className="list-disc space-y-1 pl-5">
      {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
    </ul>
  </div>;
}

export function ReceiptImageReview({ draft, activities, busy, waitingForSave, onEdit, onSave, onSelectActivity, onChooseImage }: {
  draft: ReceiptDraft; activities: ReceiptComposerActivity[]; busy: boolean; waitingForSave: boolean;
  onEdit: () => void; onSave: () => void; onSelectActivity: (id: string) => void; onChooseImage: () => void;
}) {
  const activity = draftActivities(activities).find(({ id }) => id === draft.activityId);
  const payer = activity?.members.find(({ id }) => id === draft.payerId);
  const blocker = receiptBlocker(draft, activity);
  const shares = summarizeShares(draft);
  return (
    <section aria-label="Kết quả đọc ảnh hóa đơn" className="space-y-2 rounded-xl border border-[#c7e4db] bg-white p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">{draft.title || 'Ảnh hóa đơn'}</h3>
        {draft.amount !== null && <strong className="text-[#005344]">{formatVnd(draft.amount)}</strong>}
      </div>
      {(payer || activity) && <p className="text-slate-600">{[activity?.title, payer && `${payer.name} đã trả`].filter(Boolean).join(' · ')}</p>}
      {draft.items.length > 0 && <details>
        <summary className="cursor-pointer text-[#005344]">Xem {draft.items.length} món</summary>
        <ul className="mt-1 space-y-1">
          {draft.items.map((item) => <li key={item.id} className="flex justify-between gap-2">
            <span>{item.name}</span><span>{formatVnd(item.amount)}</span>
          </li>)}
        </ul>
      </details>}
      {!!shares.size && <ul aria-label="Phần chia" className="flex flex-wrap gap-x-4 text-slate-700">
        {activity?.members.filter(({ id }) => shares.has(id)).map(({ id, name }) => <li key={id}>{name} · {formatVnd(shares.get(id) ?? 0)}</li>)}
      </ul>}
      <ReceiptWarnings warnings={draft.warnings} />
      {!activity && !waitingForSave && <label className="flex items-center gap-2">
        Hoạt động
        <select className={inputClass} value="" onChange={(event) => onSelectActivity(event.target.value)}>
          <option value="" disabled>Chọn hoạt động</option>
          {draftActivities(activities).map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>}
      {activity && blocker && !waitingForSave && <p className="text-slate-600">{blocker}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {(!blocker || waitingForSave) && <button type="button" disabled={busy} onClick={onSave}
          className="rounded-lg bg-[#005344] px-3 py-2 text-white disabled:opacity-50">
          {waitingForSave ? 'Kiểm tra lại kết quả' : 'Lưu hóa đơn'}
        </button>}
        {!waitingForSave && <>
          <button type="button" className={buttonClass} onClick={onEdit}>Chỉnh bản nháp</button>
          {!draft.receiptImage && <button type="button" className={buttonClass} onClick={onChooseImage}>Chọn ảnh khác</button>}
        </>}
      </div>
    </section>
  );
}

export function ReceiptComposer({ draft, activities, busy, locked, onChange, onDiscard, onSave, onRead }: {
  draft: ReceiptDraft; activities: ReceiptComposerActivity[]; busy: boolean; locked: boolean;
  onChange: (patch: Partial<ReceiptDraft>) => void; onDiscard: () => void; onSave: () => void; onRead: (file: File) => void;
}) {
  const [photo, setPhoto] = useState<string>();
  useEffect(() => {
    if (!draft.file) { setPhoto(undefined); return; }
    const url = URL.createObjectURL(draft.file);
    setPhoto(url);
    return () => URL.revokeObjectURL(url);
  }, [draft.file]);
  const activity = draftActivities(activities).find(({ id }) => id === draft.activityId);
  const members = activity?.members.filter(({ active }) => active !== false) ?? [];
  const memberLabel = (person: { id: string; name: string }) => members.filter(({ name }) => name === person.name).length > 1
    ? `${person.name} · …${person.id.slice(-4)}` : person.name;
  const blocker = receiptBlocker(draft, activity);
  const shares = summarizeShares(draft);
  const updateItem = (id: string, change: Partial<ReceiptDraftLine>) =>
    onChange({ items: draft.items.map((item) => item.id === id ? { ...item, ...change } : item) });
  function splitEditor(total: number, split: { participantIds: string[]; shares?: ReceiptShare[] },
    change: (patch: { participantIds: string[]; shares?: ReceiptShare[] }) => void) {
    const { participantIds, shares: fixed } = split;
    const select = (ids: string[]) => change({
      participantIds: ids,
      shares: fixed?.filter(({ personId }) => ids.includes(personId)),
    });
    return <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">Cách chia
          <select className={inputClass} value={fixed ? 'fixed' : 'equal'} onChange={(event) => change({
            participantIds, shares: event.target.value === 'fixed' ? lineShares(total, participantIds) : undefined,
          })}>
            <option value="equal">Chia đều</option><option value="fixed">Số tiền từng người</option>
          </select>
        </label>
        {fixed && <span className="text-xs text-slate-600">Đã chia {formatVnd(fixedShareTotal(fixed))} / {formatVnd(total)}</span>}
      </div>
      <div className="flex flex-wrap gap-1">
        {members.map((person) => {
          const { id } = person;
          const selected = participantIds.includes(id);
          return <button key={id} type="button" aria-pressed={selected}
            className={selected ? 'rounded-lg bg-[#005344] px-2 py-1 text-white' : buttonClass}
            onClick={() => select(selected ? participantIds.filter((value) => value !== id) : [...participantIds, id])}>
            {memberLabel(person)}
          </button>;
        })}
        {members.length > 0 && <button type="button" className={buttonClass} onClick={() => select(members.map(({ id }) => id))}>Cả nhóm</button>}
      </div>
      {fixed && <div className="grid gap-1 sm:grid-cols-2">
        {members.filter(({ id }) => participantIds.includes(id)).map((person) => (
          <label key={person.id} className="flex items-center justify-between gap-2">
            <span>{memberLabel(person)} (₫)</span>
            <input className={inputClass + ' w-24'} inputMode="numeric" value={fixed.find(({ personId }) => personId === person.id)?.amount ?? ''}
              onChange={(event) => {
                const amount = parseAmount(event.target.value);
                const others = fixed.filter(({ personId }) => personId !== person.id);
                change({ participantIds, shares: amount === null ? others : [...others, { personId: person.id, amount }] });
              }} />
          </label>
        ))}
      </div>}
    </div>;
  }
  return (
    <section aria-label="Bản nháp hóa đơn" className="rounded-xl border border-[#c7e4db] bg-white p-3 text-sm">
      <div className="mb-2 flex justify-between gap-2">
        <h3 className="font-semibold">{draft.title || 'Hóa đơn mới'} · Chưa lưu</h3>
        <button type="button" disabled={locked} className="text-[#005344] underline disabled:opacity-50" onClick={onDiscard}>Bỏ bản nháp</button>
      </div>
      <fieldset disabled={locked} className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1">Hoạt động<select className={inputClass} value={draft.activityId ?? ''} onChange={(event) => onChange({
            activityId: event.target.value || null, payerId: null, participantIds: [], shares: undefined, uploadId: undefined,
            items: draft.items.map((item) => ({ ...item, participantIds: [], shares: undefined })),
          })}><option value="">Chọn hoạt động</option>{draftActivities(activities).map(({ id, title }) => <option key={id} value={id}>{title}</option>)}</select></label>
          <label className="grid gap-1">Người trả<select className={inputClass} value={draft.payerId ?? ''} onChange={(event) => onChange({ payerId: event.target.value || null })}>
            <option value="">Chọn người đã trả</option>{members.map((person) => <option key={person.id} value={person.id}>{memberLabel(person)}</option>)}</select></label>
          <label className="grid gap-1">Tên hóa đơn<input className={inputClass} maxLength={160} value={draft.title} onChange={(event) => onChange({ title: event.target.value })} /></label>
          <label className="grid gap-1">Tổng tiền (₫)<input className={inputClass} inputMode="numeric" value={draft.amount ?? ''} onChange={(event) => onChange({ amount: parseAmount(event.target.value) })} /></label>
        </div>
        {photo && <div className="flex flex-wrap items-center gap-2">
          <a href={photo} target="_blank" rel="noreferrer"><img src={photo} className="h-16 w-14 rounded object-cover" alt="Ảnh hóa đơn đang duyệt" /></a>
          <label><input type="checkbox" checked={draft.shareImagePublicly} onChange={(event) => onChange({ shareImagePublicly: event.target.checked })} /> Chia sẻ ảnh cùng link quyết toán</label>
          <button type="button" className={buttonClass} onClick={() => draft.file && onRead(draft.file)}>Đọc lại ảnh</button>
          <button type="button" className={buttonClass} onClick={() => onChange({ file: undefined, uploadId: undefined })}>Bỏ ảnh</button>
        </div>}
        <ReceiptWarnings warnings={draft.warnings} />
        {draft.items.length ? <>
          {draft.items.map((item) => <div key={item.id} className="space-y-1 rounded-lg border border-slate-200 p-2">
            <div className="grid grid-cols-[minmax(0,1fr)_6rem_auto] gap-1">
              <input aria-label="Tên món" className={inputClass} maxLength={160} value={item.name} onChange={(event) => updateItem(item.id, { name: event.target.value })} />
              <input aria-label="Tiền món (₫)" inputMode="numeric" className={inputClass} value={item.amount} onChange={(event) => updateItem(item.id, { amount: parseAmount(event.target.value) ?? 0 })} />
              <button type="button" className={buttonClass} onClick={() => onChange({ items: draft.items.filter(({ id }) => id !== item.id) })}>Xóa</button>
            </div>
            {splitEditor(item.amount, item, (patch) => updateItem(item.id, patch))}
          </div>)}
          <button type="button" className={buttonClass} onClick={() => {
            const ids = [...new Set(draft.items.flatMap((item) => item.participantIds))];
            const amounts = draft.items.some((item) => item.shares)
              ? ids.map((personId) => ({ personId, amount: shares.get(personId) ?? 0 })) : undefined;
            onChange({ items: [], amount: draft.amount, participantIds: ids, shares: amounts });
          }}>Chuyển sang chia tổng hóa đơn</button>
        </> : splitEditor(draft.amount ?? 0, draft, onChange)}
        <button type="button" className={buttonClass} disabled={draft.items.length >= 100} onClick={() => onChange({
          shares: undefined,
          items: [...draft.items, { id: crypto.randomUUID(), name: '', amount: 0, participantIds: draft.participantIds }],
        })}>{draft.shares ? 'Chuyển sang chia theo món' : 'Thêm món'}</button>
      </fieldset>
      {!!shares.size && <ul aria-label="Phần chia" className="mt-2 flex flex-wrap gap-x-4 text-slate-700">
        {members.filter(({ id }) => shares.has(id)).map(({ id, name }) => <li key={id}>{name} · {formatVnd(shares.get(id) ?? 0)}</li>)}
      </ul>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span role="status">{busy ? 'Đang đọc hóa đơn…' : blocker}</span>
        <button type="button" disabled={busy || (!locked && Boolean(blocker))} className="rounded-lg bg-[#005344] px-3 py-2 text-white disabled:opacity-50"
          onClick={onSave}>{locked ? 'Kiểm tra lại kết quả' : 'Lưu hóa đơn'}</button>
      </div>
    </section>
  );
}
