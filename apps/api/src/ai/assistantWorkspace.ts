import { z } from "zod";
import { Prisma } from "../generated/client.js";
import { prisma } from "../lib/prisma.js";
import { activityAccess, isActivityClosed, workspacePeople } from "../routes/shared.js";
import { activitySummary } from "../routes/settlements.js";
import { allocateReceiptShares, fixedSharesSchema, matchesFixedShares, participantRows, readFixedShares, vnd as amounts } from "../lib/receipt-shares.js";

const uuid = z.uuid();
const text = z.string().trim().min(1).max(160);
const vnd = new Intl.NumberFormat("vi-VN");
const ids = z.array(uuid).max(60);
const splitFields = { participantIds: ids.nullable(), shares: fixedSharesSchema.nullable() };
const newDraftLine = z.object({ name: text, amount: amounts, ...splitFields });
const draftEdits = z.object({ itemId: uuid, ...splitFields });
const draftValues = {
  title: text.nullable(), amount: amounts.nullable(), payerId: uuid.nullable(), ...splitFields,
  items: z.array(newDraftLine).max(100).nullable(),
};
// In-progress OCR drafts can contain discounts that are not valid saved item amounts.
const draftAmount = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const draftLine = z.object({ id: uuid, name: text, amount: draftAmount, participantIds: ids, shares: fixedSharesSchema.optional() });
const receiptImageContext = z.object({
  title: z.string().max(160),
  merchantName: z.string().max(160).optional(), code: z.string().max(80).optional(),
  purchasedAt: z.iso.datetime({ offset: true }).optional(), amount: amounts.nullable(),
  warnings: z.array(z.string().max(300)).max(10),
});

export const activeDraftSchema = z.object({
  draftId: uuid, revision: z.number().int().nonnegative(), activityId: uuid.nullable(),
  title: z.string().max(160), amount: draftAmount.nullable(), payerId: uuid.nullable(),
  receiptImage: receiptImageContext.optional(),
  pendingReceiptImage: z.object({ afterUpload: z.string().max(1000).optional() }).optional(),
  participantIds: ids, shares: fixedSharesSchema.optional(), items: z.array(draftLine).max(100),
});
export type ActiveDraft = z.infer<typeof activeDraftSchema>;

export const receiptSearchSchema = z.object({
  query: text.nullable(), activityId: uuid.nullable(), from: z.iso.datetime({ offset: true }).nullable(),
  until: z.iso.datetime({ offset: true }).nullable(), offset: z.number().int().min(0).max(10000),
});

const settlementDelivery = z.object({
  channel: z.enum(["personal", "qr", "group"]),
  memberId: uuid.nullable(),
  text: z.string().trim().min(1).max(500).nullable(),
});
type SettlementDelivery = z.infer<typeof settlementDelivery>;

export const workspaceTools = {
  find_receipts: {
    description: "Tìm hóa đơn theo tên, quán, tên món, hoạt động hoặc khoảng ngày. Dùng null cho tiêu chí không nêu.",
    schema: receiptSearchSchema,
  },
  get_receipt: {
    description: "Đọc một hóa đơn và danh sách món. Dùng receiptId đang xem hoặc tìm được.",
    schema: z.object({ receiptId: uuid }),
  },
  request_receipt_image: {
    description: "Hiện nút chọn tệp khi ý định là đưa ảnh hóa đơn mới vào PayMates để đọc hoặc ghi, kể cả lời đề nghị gián tiếp hay xác nhận tiếp nối. Dựa vào ngữ cảnh, đối tượng được nhắc và chiều truyền tệp. afterUpload chỉ chứa việc người dùng đã giao để làm sau khi đọc ảnh, hoặc null.",
    schema: z.object({ activityId: uuid.nullable(), afterUpload: z.string().trim().min(1).max(1000).nullable() }),
  },
  open_receipt_draft: {
    description: "Mở bản nháp mới để ghi hóa đơn, kể cả theo từng món. Gửi items khi người dùng kể món. shares chỉ dùng khi người dùng nêu số tiền riêng của mỗi người. Một hóa đơn chọn chia tổng hoặc chia theo món.",
    schema: z.object({ activityId: uuid.nullable(), ...draftValues }),
  },
  patch_receipt_draft: {
    description: "Sửa bản nháp. items là món mới, itemAllocations sửa chia trên các món có ID. shares chứa số tiền VND từng người. Dùng null cho trường giữ nguyên. Để đổi về chia đều, gửi participantIds và shares=null.",
    schema: z.object({ ...draftValues, itemAllocations: z.array(draftEdits).max(100).nullable() }),
  },
  edit_receipt: {
    description: "Chuẩn bị sửa hóa đơn đã lưu: đổi người trả, chia tổng hoặc đổi nhóm và số tiền của từng món. approve chỉ bật khi người dùng yêu cầu duyệt hóa đơn.",
    schema: z.object({ receiptId: uuid, payerId: uuid.nullable(), ...splitFields, itemAllocations: z.array(draftEdits).max(100).nullable(), approve: z.boolean() }),
  },
  explain_balance: {
    description: "Giải thích công nợ từ từng hóa đơn và khoản đã trả. Đặt memberId null để dùng chính người hỏi.",
    schema: z.object({ activityId: uuid, memberId: uuid.nullable() }),
  },
  open_payment: {
    description: "Mở QR hoặc lấy link thanh toán của một thành viên. Lấy memberId từ hoạt động. null là chính người hỏi.",
    schema: z.object({ activityId: uuid, memberId: uuid.nullable(), mode: z.enum(["link", "qr"]) }),
  },
  prepare_mark_paid: {
    description: "Chuẩn bị duyệt ghi nhận đã thu đủ số tiền còn lại của một thành viên. Không dùng khi người dùng chỉ hỏi.",
    schema: z.object({ activityId: uuid, memberId: uuid }),
  },
  get_settlement: {
    description: "Xem bảng quyết toán của cả hoạt động, tổng tiền, người chưa thanh toán và tình trạng chốt. Chỉ đọc.",
    schema: z.object({ activityId: uuid }),
  },
  finish_activity: {
    description: "Kết thúc hoạt động và khóa thêm hóa đơn mới ngay. Chỉ dùng khi người dùng giao việc kết thúc hoặc chốt một hoạt động đã xác định. Đặt delivery nếu người dùng cũng giao chuẩn bị gửi Zalo, còn lại dùng null.",
    schema: z.object({ activityId: uuid, delivery: settlementDelivery.nullable() }),
  },
  prepare_reminders: {
    description: "Chuẩn bị gửi Zalo khi được yêu cầu. personal gửi tin nhắn riêng, qr gửi ảnh VietQR riêng cho từng người, group gửi thông báo và link vào nhóm đã liên kết. memberId null dùng cho tất cả người còn phải trả, text null dùng lời nhắc mặc định.",
    schema: settlementDelivery.extend({ activityId: uuid }),
  },
  find_people: {
    description: "Tìm người trong danh bạ của người dùng, ví dụ để thêm vào hoạt động.",
    schema: z.object({ name: text }),
  },
  prepare_add_member: {
    description: "Chuẩn bị thêm người có ID trong danh bạ vào chuyến đang mở.",
    schema: z.object({ activityId: uuid, personId: uuid }),
  },
  find_saved_groups: {
    description: "Tìm theo tên nhóm đã lưu trong workspace.",
    schema: z.object({ name: text }),
  },
  prepare_create_from_group: {
    description: "Chuẩn bị tạo chuyến từ một nhóm đã lưu có ID. Dùng tên chuyến từ yêu cầu.",
    schema: z.object({ groupId: uuid, title: text }),
  },
} as const;

type WorkspaceTool = keyof typeof workspaceTools;
export function isWorkspaceTool(name: string): name is WorkspaceTool {
  return Object.hasOwn(workspaceTools, name);
}
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll("đ", "d").trim();
const receiptAccess = (actorId: string) => ({ activity: activityAccess(actorId) });
const loadedReceipt = {
  activity: { select: { id: true, title: true, organizerPersonId: true, status: true,
    members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { id: true, displayName: true } } } } } },
  payer: { select: { id: true, displayName: true } },
  participants: true,
  items: { include: { participants: true } },
} satisfies Prisma.ReceiptInclude;

async function loadReceipt(id: string, actorId: string) {
  return prisma.receipt.findFirst({ where: { id, ...receiptAccess(actorId) }, include: loadedReceipt });
}

const unavailable = () => ({ reply: "Mình chưa tìm được dữ liệu phù hợp.", cards: [] });
const unique = (values: string[]) => [...new Set(values)];
function normalizeSplit({ participantIds, shares }: Pick<z.infer<typeof newDraftLine>, "participantIds" | "shares">) {
  if (!participantIds && !shares) return {};
  const ids = shares?.map(({ personId }) => personId) ?? [];
  return { participantIds: unique([...(participantIds ?? []), ...ids]), shares: shares ?? undefined };
}

function draftValuesPatch(fields: z.infer<z.ZodObject<typeof draftValues>>) {
  return {
    title: fields.title ?? undefined, amount: fields.amount ?? undefined, payerId: fields.payerId ?? undefined,
    ...normalizeSplit(fields),
    items: fields.items?.map((item) => ({ name: item.name, amount: item.amount, ...normalizeSplit(item) })),
  };
}

const cardForReceipt = (receipt: { id: string; activityId: string; title: string; amount: number; activity: { title: string }; purchasedAt: Date | null; createdAt: Date }, timeZone: string) => ({
  activityId: receipt.activityId, receiptId: receipt.id, label: receipt.title,
  detail: `${receipt.activity.title} · ${(receipt.purchasedAt ?? receipt.createdAt).toLocaleDateString("vi-VN", { timeZone })} · ${vnd.format(receipt.amount)} ₫`,
});

function deliveryAction(
  common: { activityId: string; requestId: string }, title: string, delivery: SettlementDelivery,
) {
  return {
    ...common, kind: delivery.channel === "group" ? "group_reminder" as const : "personal_reminders" as const,
    memberId: delivery.memberId ?? undefined, text: delivery.text ?? undefined, includeQr: delivery.channel === "qr",
    label: delivery.channel === "group" ? "Gửi thông báo vào nhóm Zalo"
      : delivery.channel === "qr" ? "Gửi ảnh VietQR qua Zalo" : "Gửi lời nhắc qua Zalo",
    detail: title,
  };
}

export async function runWorkspaceTool(tool: WorkspaceTool, raw: unknown, actorId: string, requestId: string, timeZone: string, draft?: ActiveDraft) {
  if (tool === "find_receipts") {
    const { query, activityId, from, until, offset } = workspaceTools[tool].schema.parse(raw);
    const where = [Prisma.sql`(a.organizer_person_id = ${actorId}::uuid OR EXISTS (
      SELECT 1 FROM activity_member am WHERE am.activity_id = a.id AND am.person_id = ${actorId}::uuid
      AND am.status = 'ACTIVE' AND am.removed_at IS NULL))`];
    if (activityId) where.push(Prisma.sql`r.activity_id = ${activityId}::uuid`);
    if (from) where.push(Prisma.sql`COALESCE(r.purchased_at, r.created_at) >= ${new Date(from)}`);
    if (until) where.push(Prisma.sql`COALESCE(r.purchased_at, r.created_at) < ${new Date(until)}`);
    if (query) {
      const needle = normalize(query);
      where.push(Prisma.sql`(strpos(translate(lower(unaccent(r.title)), 'đ', 'd'), ${needle}) > 0
        OR strpos(translate(lower(unaccent(coalesce(r.merchant_name, ''))), 'đ', 'd'), ${needle}) > 0
        OR EXISTS (SELECT 1 FROM receipt_item i WHERE i.receipt_id = r.id
          AND strpos(translate(lower(unaccent(i.name)), 'đ', 'd'), ${needle}) > 0))`);
    }
    const matches = await prisma.$queryRaw<Array<{ id: string; activityId: string; title: string; amount: number; activityTitle: string; purchasedAt: Date | null; createdAt: Date }>>`
      SELECT r.id, r.activity_id AS "activityId", r.title, r.amount, a.title AS "activityTitle",
             r.purchased_at AS "purchasedAt", r.created_at AS "createdAt"
      FROM receipt r JOIN activity a ON a.id = r.activity_id
      WHERE ${Prisma.join(where, " AND ")}
      ORDER BY COALESCE(r.purchased_at, r.created_at) DESC, r.id ASC LIMIT 9 OFFSET ${offset}`;
    return { reply: matches.length ? "Đây là những hóa đơn mình tìm được." : "Mình chưa tìm thấy hóa đơn phù hợp.",
      cards: matches.slice(0, 8).map((row) => cardForReceipt({ ...row, activity: { title: row.activityTitle } }, timeZone)),
      receiptPage: matches.length > 8 && offset + 8 <= 10000 ? { query, activityId, from, until, offset: offset + 8 } : undefined };
  }
  if (tool === "get_receipt" || tool === "edit_receipt") {
    const { receiptId } = workspaceTools[tool].schema.parse(raw);
    const receipt = await loadReceipt(receiptId, actorId);
    if (!receipt) return unavailable();
    const cards = [cardForReceipt(receipt, timeZone)];
    if (tool === "get_receipt") {
      const items = receipt.items.map(({ id, name, amount, participants }) => {
        const selected = participants.length ? participants : receipt.participants;
        return { id, name, amount, participantIds: selected.map(({ personId }) => personId), shares: readFixedShares(selected) };
      });
      return { cards, reply: `Hóa đơn “${receipt.title}” do ${receipt.payer.displayName} trả.`,
        data: { amount: receipt.amount, payer: receipt.payer, status: receipt.status, items,
          participantIds: receipt.participants.map(({ personId }) => personId), shares: readFixedShares(receipt.participants), members: receipt.activity.members.map((m) => m.person) } };
    }
    const edit = workspaceTools.edit_receipt.schema.parse(raw);
    if (receipt.payerId !== actorId && receipt.activity.organizerPersonId !== actorId) return unavailable();
    if (isActivityClosed(receipt.activity.status) && !(await activitySummary(receipt.activityId, actorId))?.canEditReceipts) {
      return { cards, reply: "Hóa đơn đã chốt để quyết toán." };
    }
    const people = new Map(receipt.activity.members.map(({ person }) => [person.id, person.displayName]));
    if (edit.payerId && (receipt.activity.organizerPersonId !== actorId || !people.has(edit.payerId))) {
      return { cards, reply: "Người tổ chức có thể đổi người trả sang một thành viên trong hoạt động." };
    }
    const totalSplit = normalizeSplit(edit);
    const itemAllocations = edit.itemAllocations?.map((change) => ({ itemId: change.itemId, ...normalizeSplit(change) }));
    function validSplit(amount: number, split: ReturnType<typeof normalizeSplit>) {
      const ids = split.participantIds;
      return Boolean(ids?.length && ids.every((id) => people.has(id)) &&
        (!split.shares || matchesFixedShares(amount, ids, split.shares)));
    }
    if (itemAllocations?.some((change) => {
      const item = receipt.items.find(({ id }) => id === change.itemId);
      return !item || !validSplit(item.amount, change);
    }) || (totalSplit.participantIds && (receipt.items.length > 0 || !validSplit(receipt.amount, totalSplit)))) {
      return { cards, reply: "Hãy kiểm tra lại người chia và số tiền. Tổng phần của từng người phải khớp đúng tiền của món hoặc hóa đơn." };
    }
    const partText = (amount: number, parts: Parameters<typeof allocateReceiptShares>[1]) => allocateReceiptShares(amount, parts)
      .map(({ personId, amount }) => `${people.get(personId) ?? "Thành viên cũ"} ${vnd.format(amount)} ₫`).join(", ");
    const validItems = itemAllocations?.flatMap((change) =>
      change.participantIds ? [{ ...change, participantIds: change.participantIds }] : []);
    const detail = [
      edit.payerId && `Người trả: ${receipt.payer.displayName} → ${people.get(edit.payerId)}`,
      totalSplit.participantIds && `Phần chia: ${partText(receipt.amount, receipt.participants)} → ${partText(receipt.amount, participantRows(totalSplit.participantIds, totalSplit.shares))}`,
      ...validItems?.map(({ itemId, participantIds, shares }) => {
        const item = receipt.items.find(({ id }) => id === itemId)!;
        const before = item.participants.length ? item.participants : receipt.participants;
        return `${item.name}: ${partText(item.amount, before)} → ${partText(item.amount, participantRows(participantIds, shares))}`;
      }) ?? [],
      edit.approve && "Duyệt hóa đơn.",
    ].filter(Boolean).join(" · ");
    if (!detail) return { cards, reply: "Bạn muốn sửa người trả hay phần chia của món nào?" };
    return { cards, reply: "Bạn kiểm tra thay đổi trước khi lưu nhé.", action: {
      kind: "edit_receipt" as const, activityId: receipt.activityId, requestId, receiptId,
      label: receipt.title, detail, payerId: edit.payerId ?? undefined, ...totalSplit, itemAllocations: validItems?.length ? validItems : undefined,
      expectedUpdatedAt: receipt.updatedAt.toISOString(), status: edit.approve ? "APPROVED" : undefined,
    } };
  }
  if (tool === "request_receipt_image") {
    const { activityId, afterUpload } = workspaceTools[tool].schema.parse(raw);
    const targetId = draft?.activityId ?? activityId;
    if (targetId) {
      const activity = await prisma.activity.findFirst({
        where: { id: targetId, ...activityAccess(actorId) }, select: { status: true },
      });
      if (!activity || isActivityClosed(activity.status)) {
        return { cards: [], reply: "Hãy chọn một hoạt động còn mở để ghi hóa đơn." };
      }
    }
    return { cards: [], reply: "Bạn chọn ảnh hóa đơn nhé. Mình sẽ đọc tổng tiền và từng món để bạn tiếp tục chia.", receiptImageRequest: {
      activityId: targetId, draftId: draft?.draftId, afterUpload: afterUpload ?? undefined,
    } };
  }
  if (tool === "open_receipt_draft") {
    const { activityId, ...fields } = workspaceTools[tool].schema.parse(raw);
    if (draft) return { cards: [], reply: "Bạn đang có hóa đơn chưa lưu. Hãy lưu hoặc bỏ bản nháp trước khi thêm hóa đơn khác." };
    const activity = activityId && await prisma.activity.findFirst({
      where: { id: activityId, ...activityAccess(actorId) }, select: { status: true },
    });
    if (activityId && (!activity || isActivityClosed(activity.status))) return { cards: [], reply: "Hãy chọn một hoạt động còn mở để ghi hóa đơn." };
    return { cards: [], reply: "Mình đã mở bản nháp hóa đơn.", draftPatch: {
      activityId, ...draftValuesPatch(fields),
    } };
  }
  if (tool === "patch_receipt_draft") {
    if (!draft) return unavailable();
    const { itemAllocations, ...fields } = workspaceTools[tool].schema.parse(raw);
    return { cards: [], reply: "Bạn kiểm tra phần vừa chỉnh nhé.", draftPatch: {
      draftId: draft.draftId, baseRevision: draft.revision,
      ...draftValuesPatch(fields),
      itemAllocations: itemAllocations?.map((change) => ({ itemId: change.itemId, ...normalizeSplit(change) })),
    } };
  }
  if (tool === "find_people") {
    const { name } = workspaceTools[tool].schema.parse(raw);
    const people = (await prisma.person.findMany({ where: workspacePeople(actorId), select: { id: true, displayName: true, phone: true } }))
      .filter(({ displayName }) => normalize(displayName).includes(normalize(name))).slice(0, 8)
      .map(({ id, displayName, phone }) => ({ id, name: displayName, detail: phone ? `SĐT …${phone.slice(-4)}` : `Mã …${id.slice(-4)}` }));
    return { cards: people.length > 1 ? people.map(({ id, name, detail }) => ({ choiceId: id, label: name, detail, kind: "choose" as const })) : [], reply: people.length ? "Mình tìm thấy người trong danh bạ." : "Mình chưa tìm thấy người đó trong danh bạ.", data: people };
  }
  if (tool === "find_saved_groups" || tool === "prepare_create_from_group") {
    if (tool === "find_saved_groups") {
      const { name } = workspaceTools[tool].schema.parse(raw);
      const groups = (await prisma.savedGroup.findMany({
        where: { ownerPersonId: actorId, archivedAt: null },
        select: { id: true, name: true, members: { select: { person: { select: { displayName: true } } } } },
      })).filter((group) => normalize(group.name).includes(normalize(name))).slice(0, 8)
        .map((group) => ({ ...group, members: group.members.map(({ person }) => person.displayName) }));
      return { cards: groups.length > 1 ? groups.map(({ id, name, members }) => ({ choiceId: id, label: name, detail: members.join(", "), kind: "choose" as const })) : [], reply: groups.length ? "Mình tìm thấy nhóm đã lưu." : "Mình chưa tìm thấy nhóm phù hợp.", data: groups };
    }
    const { groupId, title } = workspaceTools[tool].schema.parse(raw);
    const group = await prisma.savedGroup.findFirst({
      where: { id: groupId, ownerPersonId: actorId, archivedAt: null },
      include: { members: { include: { person: { select: { displayName: true } } } } },
    });
    if (!group) return unavailable();
    return { cards: [], reply: "Bạn kiểm tra nhóm trước khi tạo hoạt động nhé.", action: {
      kind: "create_from_group" as const, requestId, groupId, title, label: title,
      personIds: group.members.map(({ personId }) => personId),
      detail: `${group.name} · ${group.members.map(({ person }) => person.displayName).join(", ")}`,
    } };
  }
  const { activityId } = workspaceTools[tool].schema.parse(raw);
  const ownerOnly = tool === "prepare_add_member" || tool === "prepare_mark_paid" || tool === "prepare_reminders" || tool === "finish_activity";
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, ...(ownerOnly ? { organizerPersonId: actorId } : activityAccess(actorId)) },
    select: { id: true, title: true, status: true },
  });
  if (!activity) return unavailable();
  const common = { activityId, requestId };
  if (tool === "finish_activity" && !isActivityClosed(activity.status)) {
    const { delivery } = workspaceTools[tool].schema.parse(raw);
    return { cards: [], reply: "", focusId: activityId, action: {
      ...common, kind: "finish_activity" as const, label: "Kết thúc hoạt động", detail: activity.title,
      afterFinish: delivery ? deliveryAction(common, activity.title, delivery) : undefined,
    } };
  }
  if (tool === "prepare_add_member") {
    const { personId } = workspaceTools[tool].schema.parse(raw);
    const person = await prisma.person.findFirst({ where: { id: personId, ...workspacePeople(actorId) }, select: { displayName: true } });
    if (!person || isActivityClosed(activity.status)) return { cards: [], reply: "Hoạt động hoặc thành viên không còn phù hợp để thêm." };
    return { cards: [], reply: "Bạn xác nhận người cần thêm nhé.", action: {
      ...common, kind: "add_member" as const, personId, label: `Thêm ${person.displayName}`, detail: activity.title,
    } };
  }
  if (tool === "get_settlement" || tool === "finish_activity" || tool === "prepare_reminders") {
    const summary = await activitySummary(activityId, actorId);
    if (!summary) return unavailable();
    const open = !isActivityClosed(summary.status);
    const unpaid = summary.members.filter(({ amountDue }) => amountDue > 0);
    const money = (amount: number) => `${vnd.format(amount)} ₫`;
    const due = money(unpaid.reduce((total, member) => total + member.amountDue, 0));
    const state = summary.fullyPaid && !open ? "Đã quyết toán xong" : summary.paymentReady ? "Đã chốt"
      : !open ? "Chờ duyệt hóa đơn" : "Tạm tính";
    const cards = [
      { activityId, label: state, detail: `${activity.title} · Tổng chi ${money(summary.totalCost)} · ${unpaid.length} người còn ${due}` },
      ...unpaid.slice(0, 8).map((member) => ({
        activityId, memberId: member.id, label: member.name, detail: money(member.amountDue),
        kind: summary.paymentReady ? "link" as const : undefined,
      })),
    ];
    const delivery = tool === "prepare_reminders" ? workspaceTools[tool].schema.parse(raw)
      : tool === "finish_activity" ? workspaceTools[tool].schema.parse(raw).delivery : null;
    if (tool === "get_settlement" || (tool === "finish_activity" && !delivery)) {
      return { cards, reply: `${state}. Còn ${unpaid.length} người cần thanh toán ${due}.` };
    }
    if (open) {
      return { cards, reply: "Hoạt động vẫn đang diễn ra. Khi đã thêm đủ hóa đơn, bạn có thể yêu cầu mình kết thúc hoạt động để gửi lời nhắc thanh toán." };
    }
    if (delivery?.memberId && !unpaid.some(({ id }) => id === delivery.memberId)) {
      return { cards, reply: "Thành viên này hiện không còn khoản phải trả trong hoạt động." };
    }
    if (!summary.paymentReady || !delivery) return { cards, reply: summary.fullyPaid
      ? "Mọi người đã thanh toán đủ." : "Cần duyệt các hóa đơn trước khi gửi thông báo thanh toán." };
    return { cards: [], reply: "Bạn kiểm tra nơi nhận và nội dung trước khi gửi nhé.", action: deliveryAction(common, activity.title, delivery) };
  }
  const memberId = workspaceTools[tool].schema.parse(raw).memberId ?? actorId;
  const summary = await activitySummary(activityId, actorId, prisma, tool === "explain_balance" ? memberId : undefined);
  const member = summary?.members.find(({ id, status }) => id === memberId && status === "active");
  if (!summary || !member) return unavailable();
  if (tool === "prepare_mark_paid") {
    if (!summary.paymentReady || !member.amountDue) return { cards: [], reply: "Chưa có khoản đã chốt chờ thu của người này." };
    return { cards: [], reply: "Bạn xác nhận khoản đã thu nhé.", action: {
      ...common, kind: "mark_paid" as const, memberId, expectedAmountDue: member.amountDue,
      label: `Ghi nhận đã thu của ${member.name}`, detail: `${activity.title} · ${vnd.format(member.amountDue)} ₫`,
    } };
  }
  if (tool === "open_payment") {
    const { mode } = workspaceTools[tool].schema.parse(raw);
    return { cards: [{ activityId, memberId, kind: mode, label: member.name, detail: activity.title }],
      reply: mode === "link" ? "Đây là link thanh toán của thành viên." : "Mở chi tiết để xem VietQR và số dư hiện tại." };
  }
  const money = (value: number) => `${vnd.format(value)} ₫`;
  const { shouldPay, advancePaid, amountPaid, amountDue } = member;
  const label = summary.paymentReady || summary.status === "COMPLETED" ? "Còn phải trả" : "Tạm tính";
  return {
    cards: [{ activityId, label: `${member.name} · ${label} ${money(amountDue)}`,
      detail: `Phần chi ${money(shouldPay)} · Đã ứng ${money(advancePaid)} · Đã thanh toán ${money(amountPaid)}` },
      ...(summary.breakdown ?? []).slice(0, 12).map((line) => ({
        activityId, receiptId: line.receiptId, label: line.name, detail: `${line.receiptCode} · ${money(line.share)}`,
      }))],
    reply: `${member.name} ${label.toLocaleLowerCase("vi")} ${money(amountDue)} trong “${activity.title}”.`,
    data: { shouldPay, advancePaid, amountPaid, amountDue, breakdown: summary.breakdown?.slice(0, 12) },
  };
}
