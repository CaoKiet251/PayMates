import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { activityAccess, isActivityClosed } from "../routes/shared.js";
import { activitySummary } from "../routes/settlements.js";

const name = z.string().trim().min(1).max(160);
const participants = { allParticipants: z.boolean(), participantNames: z.array(name).max(40) };

export const actionTools = {
  prepare_receipt: {
    description: "Chuẩn bị hóa đơn chia đều để duyệt. Dùng activityId đã biết. amount là số VND. Điền tên người trả và tập người chia. allParticipants chỉ bật khi chia cho mọi người.",
    schema: z.object({ activityId: z.uuid(), title: name, amount: z.number().int().min(1).max(2_147_483_647), payerName: name, ...participants }),
  },
  prepare_split: {
    description: "Chuẩn bị đổi danh sách chia đều của hóa đơn hiện có. Lấy receiptId từ get_activity.",
    schema: z.object({ activityId: z.uuid(), receiptId: z.uuid(), ...participants }),
  },
  prepare_reminder: {
    description: "Chuẩn bị lời nhắc thanh toán qua Zalo cho một thành viên khi người dùng yêu cầu. Dùng text null cho lời nhắc mặc định. Khi được nhờ soạn nội dung riêng, viết ngắn gọn, thân thiện và tránh gây áp lực. Giữ nguyên lời nhắn nếu người dùng muốn gửi nguyên văn.",
    schema: z.object({ activityId: z.uuid(), memberName: name, text: z.string().trim().min(1).max(500).nullable() }),
  },
} as const;

export type AssistantAction = { activityId: string; label: string; detail: string; requestId: string } & (
  | { kind: "receipt"; title: string; amount: number; payerId: string; participantIds: string[] }
  | { kind: "split"; receiptId: string; participantIds: string[]; expectedUpdatedAt: string }
  | { kind: "reminder"; memberId: string; text: string }
);
type Preparation = { reply: string; action?: AssistantAction };

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

function normalizeName(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d").trim().replace(/\s+/g, " ");
}

export async function prepareAssistantAction(tool: string, raw: unknown, actorId: string, requestId: string): Promise<Preparation> {
  const receipt = tool === "prepare_receipt" ? actionTools.prepare_receipt.schema.parse(raw) : undefined;
  const split = tool === "prepare_split" ? actionTools.prepare_split.schema.parse(raw) : undefined;
  const reminder = tool === "prepare_reminder" ? actionTools.prepare_reminder.schema.parse(raw) : undefined;
  const activityId = receipt?.activityId ?? split?.activityId ?? reminder?.activityId;
  if (!activityId) return { reply: "Mình chưa có thao tác phù hợp." };

  const activity = await prisma.activity.findFirst({
    where: { id: activityId, ...activityAccess(actorId) },
    select: {
      title: true, status: true, organizerPersonId: true,
      members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { id: true, displayName: true, zaloChatId: true } } } },
    },
  });
  if (!activity) return { reply: "Mình chưa tìm được hoạt động đó." };
  if (receipt && isActivityClosed(activity.status)) return { reply: "Hoạt động đã kết thúc và không nhận thêm hóa đơn." };
  if (split && isActivityClosed(activity.status) && !(await activitySummary(activityId, actorId))?.canEditReceipts) {
    return { reply: "Hóa đơn đã chốt để quyết toán." };
  }

  const members = activity.members.map(({ person }) => person);
  function findMember(mention: string) {
    const search = normalizeName(mention);
    if (search === "minh" || search === "toi") return members.find(({ id }) => id === actorId);
    const exact = members.filter(({ displayName }) => normalizeName(displayName) === search);
    if (exact.length) return exact.length === 1 ? exact[0] : undefined;
    const partial = members.filter(({ displayName }) => normalizeName(displayName).split(" ").includes(search));
    return partial.length === 1 ? partial[0] : undefined;
  }

  const common = { activityId, requestId };
  if (reminder) {
    if (!(await activitySummary(activityId, actorId))?.paymentReady) {
      return { reply: "Cần kết thúc hoạt động và chốt hóa đơn trước khi nhắc thanh toán." };
    }
    const member = findMember(reminder.memberName);
    if (activity.organizerPersonId !== actorId) return { reply: "Chỉ người tổ chức có thể nhắc qua Zalo." };
    if (!member) return { reply: `Bạn muốn nhắc thành viên nào tên “${reminder.memberName}”?` };
    if (!member.zaloChatId) return { reply: `${member.displayName} chưa liên kết Zalo.` };
    const text = reminder.text ?? `Chào bạn! Khi tiện, bạn xem và thanh toán phần chi phí của mình cho “${activity.title}” trên PayMates nhé. Cảm ơn bạn!`;
    return { reply: "Bạn xem người nhận và nội dung trước khi gửi nhé.",
      action: { ...common, kind: "reminder", label: `Nhắc ${member.displayName} qua Zalo`, detail: text, text, memberId: member.id } };
  }

  const allocation = receipt ?? split!;
  const selected = [...new Set(allocation.allParticipants ? members : allocation.participantNames.map(findMember))];
  if (!selected.length || selected.some((member) => !member)) {
    return { reply: `Bạn muốn chia khoản này cho những ai trong “${activity.title}”?` };
  }
  const people = selected.filter((member) => member !== undefined);
  const participantIds = people.map(({ id }) => id);
  const splitDetail = `Chia đều cho ${people.map(({ displayName }) => displayName).join(", ")}`;

  if (receipt) {
    const payer = findMember(receipt.payerName);
    if (!payer) return { reply: `Ai là người trả khoản “${receipt.title}” trong “${activity.title}”?` };
    return { reply: "Bạn xem qua hóa đơn trước khi lưu nhé.",
      action: { ...common, kind: "receipt", title: receipt.title, amount: receipt.amount, payerId: payer.id, participantIds,
        label: `${receipt.title} · ${vnd.format(receipt.amount)}`, detail: `${activity.title} · ${payer.displayName} trả. ${splitDetail}.` } };
  }

  const bill = await prisma.receipt.findFirst({
    where: { id: split!.receiptId, activityId, OR: [{ payerId: actorId }, { activity: { organizerPersonId: actorId } }] },
    select: { id: true, title: true, amount: true, updatedAt: true, _count: { select: { items: true } } },
  });
  if (!bill) return { reply: "Mình chưa tìm được hóa đơn bạn có quyền sửa." };
  if (bill._count.items) return { reply: "Hóa đơn này có nhiều món. Bạn có thể chỉnh phần chia trong Thao tác nâng cao." };
  return { reply: "Bạn xem cách chia mới trước khi lưu nhé.",
    action: { ...common, kind: "split", receiptId: bill.id, expectedUpdatedAt: bill.updatedAt.toISOString(), participantIds, label: `Chia lại · ${bill.title}`,
      detail: `${activity.title} · ${vnd.format(bill.amount)}. ${splitDetail}.` } };
}
