import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { activityAccess, workspacePeople } from "../routes/shared.js";
import { balanceRelations, calculateActivityBalance } from "../routes/settlements.js";
import { callAssistantModel, AiProviderError } from "./openai.js";
import type { AssistantAction } from "./assistantActions.js";
import { actionTools, prepareAssistantAction } from "./assistantActions.js";
import { assistantPrompt, assistantPromptVersion } from "./assistantPrompt.js";

const reference = z.string().trim().min(1).max(160);
const uuid = z.uuid();
const date = z.iso.datetime({ offset: true });
const dateRange = { from: date.nullable(), until: date.nullable() };

export const assistantTurnInput = z.object({
  sessionId: uuid,
  turnId: uuid,
  kind: z.enum(["message", "greeting", "created"]),
  entryIntent: z.enum(["assistant", "create_activity"]),
  text: z.string().trim().min(1).max(4000).optional(),
  visibleActivityId: uuid.optional(),
  referencedActivityId: uuid.optional(),
  createdActivityId: uuid.optional(),
  timeZone: z.string().max(80),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) })).max(12),
}).refine((input) => input.kind === "message" ? !!input.text : input.kind !== "created" || !!input.createdActivityId);

type Actor = { id: string; displayName: string };
type Turn = z.infer<typeof assistantTurnInput>;
type Card = { label: string; detail?: string; activityId?: string; kind?: "choose" };
type Creation = { title: string; description?: string; startsAt?: string; personIds: string[]; newMemberNames: string[]; clientRequestId: string; continuation?: string };
type Result = { reply: string; cards: Card[]; focusId?: string | null; creation?: Creation; action?: AssistantAction };

const tools = {
  find_activities: {
    description: "Tìm hoạt động theo cụm tên, tên thành viên, trạng thái và khoảng ngày [from, until). Các tiêu chí không được hỏi đặt null.",
    schema: z.object({ title: reference.nullable(), member: reference.nullable(), status: z.enum(["active", "settlement", "clarification", "completed"]).nullable(), ...dateRange }),
  },
  get_activity: {
    description: "Đọc thành viên, người trả, tổng và hóa đơn của một hoạt động có ID đã biết.",
    schema: z.object({ activityId: uuid }),
  },
  get_balances: {
    description: "Tra số người và khoản chưa thanh toán. activityId null nghĩa là toàn phạm vi lịch sử theo ngày. scope self chỉ tính người dùng, owed_to_me chỉ tính khoản có người dùng là bên nhận đã ghi rõ. Đặt cả hai ngày null khi không giới hạn.",
    schema: z.object({ activityId: uuid.nullable(), scope: z.enum(["unpaid", "self", "owed_to_me"]), ...dateRange }),
  },
  prepare_activity_creation: {
    description: "Chuẩn bị hoạt động khi người dùng giao việc tạo. Gửi toàn bộ tên. personId chỉ dùng khi đã chọn ứng viên từ tool. Đặt continuation thành phần yêu cầu còn lại chỉ khi người dùng giao cả hai việc. Ví dụ: thêm tiền taxi rồi chia đều. Chưa ghi dữ liệu.",
    schema: z.object({
      title: reference, description: z.string().max(1000).nullable(), startsAt: date.nullable(),
      continuation: z.string().max(1000).nullable(),
      members: z.array(z.object({ name: z.string().trim().min(1).max(120), personId: uuid.nullable() })).min(1).max(40),
    }),
  },
} as const;

const toolDefinitions = Object.entries({ ...tools, ...actionTools }).map(([name, { description, schema }]) => ({
  type: "function", name, description, strict: true,
  parameters: { ...z.toJSONSchema(schema), $schema: undefined },
}));

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d").trim().replace(/\s+/g, " ");
}

function inRange(activity: { startsAt: Date | null; createdAt: Date }, from: string | null, until: string | null) {
  const date = activity.startsAt ?? activity.createdAt;
  return (!from || date >= new Date(from)) && (!until || date < new Date(until));
}

function activityCard(activity: { id: string; title: string; startsAt: Date | null; createdAt: Date; status: string }, timeZone: string): Card {
  return {
    activityId: activity.id, label: activity.title,
    detail: new Intl.DateTimeFormat("vi-VN", { timeZone, dateStyle: "medium" }).format(activity.startsAt ?? activity.createdAt),
  };
}

async function findActivities(args: z.infer<typeof tools.find_activities.schema>, actor: Actor, timeZone: string) {
  const rows = await prisma.activity.findMany({
    where: { ...activityAccess(actor.id), status: args.status?.toUpperCase() },
    select: {
      id: true, title: true, startsAt: true, createdAt: true, status: true,
      members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { displayName: true } } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const title = normalize(args.title ?? "");
  const member = normalize(args.member ?? "");
  const matches = rows.filter((row) => inRange(row, args.from, args.until) && normalize(row.title).includes(title)
    && (!member || row.members.some(({ person }) => normalize(person.displayName).includes(member))));
  return { total: matches.length, cards: matches.slice(0, 8).map((row) => activityCard(row, timeZone)) };
}

async function getActivity(actor: Actor, activityId: string, timeZone: string) {
  const row = await prisma.activity.findFirst({
    where: { id: activityId, ...activityAccess(actor.id) },
    select: {
      id: true, title: true, status: true, startsAt: true, createdAt: true,
      members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { displayName: true } } } },
      receipts: { select: { id: true, title: true, amount: true, status: true, payer: { select: { displayName: true } } } },
    },
  });
  if (!row) return { status: "unavailable" as const };
  return {
    status: "ok" as const, cards: [activityCard(row, timeZone)],
    activity: {
      id: row.id, title: row.title, status: row.status, members: row.members.map(({ person }) => person.displayName),
      receiptCount: row.receipts.length, totalVnd: row.receipts.reduce((sum, item) => sum + item.amount, 0),
      receipts: row.receipts.slice(0, 12).map(({ id, title, amount, status, payer }) => ({ id, title, amount, status, payer: payer.displayName })),
    },
  };
}

async function getBalances(args: z.infer<typeof tools.get_balances.schema>, actor: Actor, timeZone: string) {
  const activities = await prisma.activity.findMany({
    where: { ...activityAccess(actor.id), id: args.activityId ?? undefined },
    include: balanceRelations,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const scoped = activities.filter((row) => inRange(row, args.from, args.until));
  if (args.activityId && !scoped.length) return { status: "unavailable" as const };
  const rows = scoped.flatMap((activity) => {
    const balance = calculateActivityBalance(activity);
    return balance.members.flatMap((member) => {
      if (!member.amountDue || (args.scope === "self" && member.id !== actor.id)) return [];
      const attributed = args.scope === "owed_to_me"
        ? activity.settlements.some((row) => row.status === "PENDING" && row.debtorId === member.id &&
            row.creditorId === actor.id && row.amount === member.amountDue)
        : true;
      if (!attributed) return [];
      return [{ activity, personId: member.id, name: member.name, amountVnd: member.amountDue, paymentReady: balance.paymentReady }];
    });
  });
  const aggregate = (items: typeof rows) => ({
    people: new Set(items.map(({ personId }) => personId)).size,
    activities: new Set(items.map(({ activity }) => activity.id)).size,
    installments: items.length, amountVnd: items.reduce((sum, { amountVnd }) => sum + amountVnd, 0),
  });
  const confirmed = aggregate(rows.filter(({ paymentReady }) => paymentReady));
  const provisional = aggregate(rows.filter(({ paymentReady }) => !paymentReady));
  const format = new Intl.NumberFormat("vi-VN");
  return {
    status: "ok" as const, asOf: new Date().toISOString(), scope: args.scope, confirmed, provisional,
    attribution: args.scope === "owed_to_me" ? "Chỉ khoản có người nhận và số dư khớp trong quyết toán chờ xử lý. Các khoản khác chưa xác định được chủ nợ." : undefined,
    cards: [
      { label: args.scope === "owed_to_me" ? "Đã chốt · Bạn là người nhận được ghi nhận" : "Đã chốt", detail: `${confirmed.people} người · ${confirmed.installments} khoản · ${format.format(confirmed.amountVnd)} ₫` },
      ...(provisional.installments ? [{ label: "Tạm tính", detail: `${provisional.people} người · ${provisional.installments} khoản · ${format.format(provisional.amountVnd)} ₫` }] : []),
      ...rows.slice(0, 8).map(({ activity, name, amountVnd, paymentReady }) => ({
        ...activityCard(activity, timeZone),
        label: `${name} · ${activity.title}`, detail: `${format.format(amountVnd)} ₫${paymentReady ? "" : " · Tạm tính"}`,
      })),
    ],
  };
}

async function prepareCreation(args: z.infer<typeof tools.prepare_activity_creation.schema>, actor: Actor, turnId: string) {
  const people = await prisma.person.findMany({ where: workspacePeople(actor.id), select: { id: true, displayName: true }, orderBy: { id: "asc" } });
  const personIds = new Set([actor.id]);
  const newNames = new Map<string, string>();
  for (const { name, personId } of args.members) {
    const search = normalize(name);
    if (["toi", "minh", "ban than toi"].includes(search)) continue;
    const exact = people.filter(({ displayName }) => normalize(displayName) === search);
    const candidates = exact.length ? exact : people.filter(({ displayName }) => normalize(displayName).split(" ").includes(search));
    const chosen = personId ? candidates.find(({ id }) => id === personId) : candidates.length === 1 ? candidates[0] : undefined;
    if (chosen) {
      personIds.add(chosen.id);
    } else if (candidates.length) {
      return { status: "ambiguous" as const, name, draft: args, candidates: candidates.slice(0, 6) };
    } else if (personId) {
      return { status: "invalid_person" as const, name };
    } else {
      newNames.set(search, name);
    }
  }
  return {
    status: "ready" as const,
    creation: { title: args.title, description: args.description ?? undefined, startsAt: args.startsAt ?? undefined,
      personIds: [...personIds], newMemberNames: [...newNames.values()], clientRequestId: turnId, continuation: args.continuation ?? undefined } satisfies Creation,
  };
}

const responseSchema = z.object({ output: z.array(z.record(z.string(), z.unknown())) });
const functionCall = z.object({ type: z.literal("function_call"), name: z.string(), arguments: z.string(), call_id: z.string() });
const outputMessage = z.object({ type: z.literal("message"), content: z.array(z.object({ type: z.string(), text: z.string().optional() })) });

export async function runAssistantTurn(turn: Turn, actor: Actor, requestSignal: AbortSignal): Promise<Result> {
  const started = performance.now();
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(18_000)]);
  let timeZone = turn.timeZone;
  try { new Intl.DateTimeFormat("vi-VN", { timeZone }); } catch { timeZone = "Asia/Ho_Chi_Minh"; }
  const contextIds = [...new Set([turn.visibleActivityId, turn.referencedActivityId, turn.createdActivityId].filter((id): id is string => !!id))];
  const references = contextIds.length ? await prisma.activity.findMany({
    where: { ...activityAccess(actor.id), id: { in: contextIds } },
    select: { id: true, title: true, status: true },
  }) : [];
  const visible = references.find(({ id }) => id === turn.visibleActivityId);
  const referenced = references.find(({ id }) => id === turn.referencedActivityId);
  const created = references.find(({ id }) => id === turn.createdActivityId);
  if (turn.kind === "created" && !created) return { reply: "Mình chưa đọc được hoạt động vừa tạo.", cards: [] };
  const pendingSettlements = turn.kind === "greeting" && turn.entryIntent === "assistant" && !visible
    ? await prisma.activity.count({ where: { ...activityAccess(actor.id), status: "SETTLEMENT" } })
    : undefined;
  const input: unknown[] = [
    { role: "user", content: JSON.stringify({ data: { now: new Date().toISOString(), timeZone, actorName: actor.displayName, entryIntent: turn.entryIntent, visible, referenced, created, pendingSettlements } }) },
    ...turn.history.map(({ role, text }) => ({ role, content: text })),
    { role: "user", content: turn.kind === "message" ? turn.text : turn.kind === "greeting" ? "Chào mở phiên theo dữ kiện trên." : "Thông báo ngắn rằng hoạt động trong trường created vừa lưu thành công." },
  ];
  let result: Result | undefined;
  let callCount = 0;

  try {
    while (callCount < 3) {
      callCount += 1;
      signal.throwIfAborted();
      const response = responseSchema.parse(await callAssistantModel({
        instructions: assistantPrompt, input,
        tools: turn.kind === "message" && callCount < 3 ? toolDefinitions : [],
        parallel_tool_calls: false,
      }, signal));
      const call = response.output.map((item) => functionCall.safeParse(item)).find(({ success }) => success)?.data;
      if (!call) {
        const reply = response.output.flatMap((item) => {
          const message = outputMessage.safeParse(item);
          return message.success ? message.data.content.filter(({ type }) => type === "output_text").map(({ text }) => text ?? "") : [];
        }).join(" ").trim();
        if (reply) return { ...(result ?? { cards: [] }), reply };
        break;
      }
      if (turn.kind !== "message" || callCount === 3) break;
      const args: unknown = JSON.parse(call.arguments);
      let answer: unknown;
      if (call.name === "find_activities") {
        const found = await findActivities(tools.find_activities.schema.parse(args), actor, timeZone);
        result = { cards: found.cards, focusId: found.total === 1 ? found.cards[0]?.activityId : null,
          reply: found.total ? `Mình tìm thấy ${found.total} hoạt động.` : "Mình chưa tìm thấy hoạt động phù hợp." };
        answer = found;
      } else if (call.name === "get_activity") {
        const detail = await getActivity(actor, tools.get_activity.schema.parse(args).activityId, timeZone);
        result = detail.status === "ok"
          ? { cards: detail.cards, focusId: detail.activity.id, reply: `Mình đã mở thông tin ${detail.activity.title}.` }
          : { cards: [], reply: "Mình chưa tìm được hoạt động đó trong workspace của bạn." };
        answer = detail;
      } else if (call.name === "get_balances") {
        const query = tools.get_balances.schema.parse(args);
        const balances = await getBalances(query, actor, timeZone);
        result = balances.status === "ok"
          ? { cards: balances.cards, focusId: query.activityId, reply: balances.attribution ?? `Có ${balances.confirmed.people} người còn khoản phải trả đã chốt${balances.provisional.people ? " và có khoản tạm tính" : ""}.` }
          : { cards: [], reply: "Mình chưa đọc được quyết toán của hoạt động đó." };
        answer = balances;
      } else if (call.name === "prepare_activity_creation") {
        const draft = await prepareCreation(tools.prepare_activity_creation.schema.parse(args), actor, turn.turnId);
        if (draft.status === "ready") return { creation: draft.creation, cards: [], reply: "" };
        if (draft.status === "ambiguous") {
          result = { cards: draft.candidates.map(({ displayName }) => ({ label: displayName, kind: "choose" })),
            reply: `Bạn muốn thêm ${draft.candidates.map(({ displayName }) => displayName).join(" hay ")}?` };
        }
        answer = draft;
      } else {
        const proposal = await prepareAssistantAction(call.name, args, actor.id, turn.turnId);
        if (proposal.action) return { cards: [], reply: proposal.reply, action: proposal.action, focusId: proposal.action.activityId };
        result = { cards: [], reply: proposal.reply };
        answer = { status: "needs_input", message: proposal.reply };
      }
      input.push(...response.output, { type: "function_call_output", call_id: call.call_id, output: JSON.stringify(answer) });
    }
  } catch (error) {
    if (!result) throw error;
  } finally {
    console.info("assistant_turn", { prompt: assistantPromptVersion, kind: turn.kind, callCount, durationMs: Math.round(performance.now() - started) });
  }
  if (result) return result;
  if (turn.kind === "greeting") return { cards: [], reply: "Chào bạn, mình nghe đây." };
  throw new AiProviderError("AI_EMPTY_OUTPUT", "Trợ lý chưa trả lời được. Bạn thử lại nhé.");
}
