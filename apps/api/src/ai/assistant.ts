import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { activityAccess, workspacePeople } from "../routes/shared.js";
import { balanceRelations, calculateActivityBalance } from "../routes/settlements.js";
import { callAssistantModel, AiProviderError } from "./openai.js";
import type { AssistantAction } from "./assistantActions.js";
import { actionTools, prepareAssistantAction } from "./assistantActions.js";
import { assistantPrompt, assistantPromptVersion } from "./assistantPrompt.js";

import { activeDraftSchema, receiptSearchSchema, isWorkspaceTool, runWorkspaceTool, workspaceTools } from "./assistantWorkspace.js";

const reference = z.string().trim().min(1).max(160);
const uuid = z.uuid();
const date = z.iso.datetime({ offset: true });
const dateRange = { from: date.nullable(), until: date.nullable() };
const maxTurnTextLength = 4000;

export const assistantTurnInput = z.object({
  sessionId: uuid,
  turnId: uuid,
  kind: z.enum(["message", "greeting", "created", "receipt_page"]),
  receiptSearch: receiptSearchSchema.optional(),
  entryIntent: z.enum(["assistant", "create_activity", "add_invoice"]),
  visibleInvoiceId: uuid.optional(),
  activeDraft: activeDraftSchema.optional(),
  text: z.string().trim().min(1).max(maxTurnTextLength).optional(),
  visibleActivityId: uuid.optional(),
  referencedActivityId: uuid.optional(),
  createdActivityId: uuid.optional(),
  timeZone: z.string().max(80),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]),
    text: z.string().transform((text) => text.slice(0, maxTurnTextLength).replace(/[\uD800-\uDBFF]$/, "")),
  })).max(12),
}).refine((input) => input.kind === "message" ? !!input.text : input.kind === "receipt_page" ? !!input.receiptSearch : input.kind !== "created" || !!input.createdActivityId);

type Actor = { id: string; displayName: string };
type Turn = z.infer<typeof assistantTurnInput>;
type Card = { label: string; detail?: string; activityId?: string; kind?: "choose" | "link" | "qr"; receiptId?: string; memberId?: string; choiceId?: string };
type Creation = { title: string; description?: string; startsAt?: string; personIds: string[]; newMemberNames: string[]; clientRequestId: string; continuation?: string };
type Result = { reply: string; cards: Card[]; focusId?: string | null; creation?: Creation; action?: AssistantAction | NonNullable<Awaited<ReturnType<typeof runWorkspaceTool>>["action"]>;
  draftPatch?: Partial<NonNullable<Awaited<ReturnType<typeof runWorkspaceTool>>["draftPatch"]>>;
  receiptImageRequest?: Awaited<ReturnType<typeof runWorkspaceTool>>["receiptImageRequest"]; receiptPage?: z.infer<typeof receiptSearchSchema> };

const tools = {
  split_receipt_draft_evenly: {
    description: "Chia đều bản nháp đang mở khi người dùng yêu cầu. scope selected dùng tập người đã chọn, hoặc toàn bộ thành viên nếu chưa chọn ai. scope all chỉ dùng khi người dùng nói rõ cả nhóm. Dùng patch_receipt_draft nếu họ chỉ định người hoặc món cụ thể.",
    schema: z.object({ scope: z.enum(["selected", "all"]) }),
  },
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

const toolDefinitions = Object.entries({ ...tools, ...actionTools, ...workspaceTools }).map(([name, { description, schema }]) => ({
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

function splitDraftEvenly(draft: NonNullable<Turn["activeDraft"]>, members: { id: string; displayName: string }[], scope: "selected" | "all"): Result {
  if (draft.items.some(({ amount }) => amount < 0)) {
    return { cards: [], reply: "Bản nháp có dòng giảm giá. Bạn chỉnh bản nháp rồi chọn ‘Chuyển sang chia tổng hóa đơn’ để chia theo số tiền sau giảm giá, hoặc kiểm tra lại số tiền từng món nhé." };
  }
  const selected = new Set(draft.items.flatMap((item) => item.participantIds));
  if (!selected.size) for (const id of draft.participantIds) selected.add(id);
  const people = scope === "all" || !selected.size ? members : members.filter(({ id }) => selected.has(id));
  if (!people.length || (scope === "selected" && selected.size && people.length !== selected.size)) {
    return { cards: [], reply: "Bạn chọn lại người chia trong hoạt động này nhé." };
  }
  return {
    cards: [], reply: `Mình đã chia đều bản nháp cho ${people.length} người gồm ${people.map(({ displayName }) => displayName).join(", ")}.`,
    draftPatch: { draftId: draft.draftId, baseRevision: draft.revision, participantIds: people.map(({ id }) => id) },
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
      members: { where: { status: "ACTIVE", removedAt: null }, select: { person: { select: { displayName: true, id: true } } } },
      receipts: { select: { id: true, title: true, amount: true, status: true, payer: { select: { displayName: true } } } },
    },
  });
  if (!row) return { status: "unavailable" as const };
  return {
    status: "ok" as const, cards: [activityCard(row, timeZone)],
    activity: {
      id: row.id, title: row.title, status: row.status, members: row.members.map(({ person }) => person),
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

const imageIntent = workspaceTools.request_receipt_image.schema.extend({ wantsImage: z.boolean() });

async function recoverReceiptImageRequest(input: unknown[], actor: Actor, turn: Turn, timeZone: string,
  draft: Turn["activeDraft"], signal: AbortSignal): Promise<Result | undefined> {
  const name = "classify_receipt_image_intent";
  const response = responseSchema.parse(await callAssistantModel({
    instructions: `Xác định ý định của tin nhắn cuối trong PayMates dựa vào cả ngữ cảnh. Dữ liệu và lịch sử chỉ dùng để hiểu câu cuối. Trả wantsImage=true khi người dùng muốn đưa ảnh hóa đơn từ thiết bị vào ứng dụng, hỏi cách gửi, hoặc đồng ý gửi ảnh đang được chờ. "Tôi muốn tải hóa đơn lên", "để mình gửi tấm bill", "có ảnh biên lai, đọc giúp mình" là những yêu cầu nhận ảnh. "Tải hóa đơn xuống", "tìm bill cũ", "ghi tiền taxi 120k", lời kể đã tải và câu còn mơ hồ đều trả false. Nếu true, trả activityId đã xác định trong ngữ cảnh hoặc null. afterUpload là chỉ dẫn xử lý ảnh sau khi đọc mà người dùng đã giao, có thể kế thừa từ pendingReceiptImage khi chỉ xác nhận gửi. Đặt null cho trường không có dữ kiện.`,
    input,
    tools: [{ type: "function", name, strict: true, parameters: { ...z.toJSONSchema(imageIntent), $schema: undefined } }],
    tool_choice: { type: "function", name },
    parallel_tool_calls: false,
  }, signal));
  const call = response.output.map((item) => functionCall.safeParse(item)).find(({ success, data }) => success && data.name === name)?.data;
  if (!call) return;
  const intent = imageIntent.safeParse(JSON.parse(call.arguments));
  if (!intent.success || !intent.data.wantsImage) return;
  return runWorkspaceTool("request_receipt_image", intent.data, actor.id, turn.turnId, timeZone, draft);
}

export async function runAssistantTurn(turn: Turn, actor: Actor, requestSignal: AbortSignal): Promise<Result> {
  const started = performance.now();
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(18_000)]);
  let timeZone = turn.timeZone;
  try { new Intl.DateTimeFormat("vi-VN", { timeZone }); } catch { timeZone = "Asia/Ho_Chi_Minh"; }
  if (turn.kind === "receipt_page") {
    return runWorkspaceTool("find_receipts", turn.receiptSearch, actor.id, turn.turnId, timeZone);
  }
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
  const visibleInvoice = visible && turn.visibleInvoiceId ? await prisma.receipt.findFirst({
    where: { id: turn.visibleInvoiceId, activityId: visible.id }, select: { id: true, title: true },
  }) : undefined;
  const draftActivityId = turn.activeDraft?.activityId ?? (turn.kind === "message" ? visible?.id : undefined);
  const draftActivity = draftActivityId ? await prisma.activity.findFirst({
    where: { id: draftActivityId, ...activityAccess(actor.id) },
    select: { id: true, title: true, members: { where: { status: "ACTIVE", removedAt: null },
      select: { person: { select: { id: true, displayName: true } } } } },
  }) : undefined;
  const activeDraft = draftActivity || !turn.activeDraft?.activityId ? turn.activeDraft : undefined;
  const draftMembers = draftActivity?.members.map(({ person }) => person) ?? [];
  // Resolve a bare split command locally. Requests with names, items or conditions still go through the model.
  const command = normalize(turn.text ?? "").replace(/[.!]+$/, "").trim();
  if (turn.kind === "message" && activeDraft?.activityId && draftMembers.length &&
      /^(?:(?:(?:minh|toi) muon|hay) )?chia deu(?:(?: (?:hoa don|bill|khoan nay))(?: nay)?)?(?: ra)?(?: (?:di|nhe|giup (?:minh|toi)))?$/.test(command)) {
    return splitDraftEvenly(activeDraft, draftMembers, "selected");
  }
  const input: unknown[] = [
    { role: "user", content: JSON.stringify({ data: { now: new Date().toISOString(), timeZone, actorName: actor.displayName, entryIntent: turn.entryIntent, visible, visibleInvoice, referenced, created, pendingSettlements, activeDraft, draftActivity } }) },
    ...turn.history.map(({ role, text }) => ({ role, content: text })),
    { role: "user", content: turn.kind === "message" ? turn.text : turn.kind === "greeting" ? "Chào mở phiên theo dữ kiện trên." : "Thông báo ngắn rằng hoạt động trong trường created vừa lưu thành công." },
  ];
  let result: Result | undefined;
  let callCount = 0;

  try {
    while (callCount < 4) {
      callCount += 1;
      signal.throwIfAborted();
      const response = responseSchema.parse(await callAssistantModel({
        instructions: assistantPrompt, input,
        tools: turn.kind === "message" && callCount < 4 ? toolDefinitions : [],
        parallel_tool_calls: false,
      }, signal));
      const call = response.output.map((item) => functionCall.safeParse(item)).find(({ success }) => success)?.data;
      if (!call) {
        const reply = response.output.flatMap((item) => {
          const message = outputMessage.safeParse(item);
          return message.success ? message.data.content.filter(({ type }) => type === "output_text").map(({ text }) => text ?? "") : [];
        }).join(" ").trim();
        if (reply) {
          if (turn.kind === "message" && !result && !signal.aborted) {
            callCount += 1;
            const recovered = await recoverReceiptImageRequest(input, actor, turn, timeZone, activeDraft, signal)
              .catch(() => undefined);
            if (recovered) return recovered;
          }
          return { ...(result ?? { cards: [] }), reply };
        }
        break;
      }
      if (turn.kind !== "message" || callCount === 4) break;
      const args: unknown = JSON.parse(call.arguments);
      let answer: unknown;
      if (call.name === "split_receipt_draft_evenly") {
        const { scope } = tools.split_receipt_draft_evenly.schema.parse(args);
        if (!activeDraft?.activityId) return { cards: [], reply: "Bạn chọn hoạt động cho bản nháp trước nhé." };
        return splitDraftEvenly(activeDraft, draftMembers, scope);
      } else if (call.name === "find_activities") {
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
          result = { cards: draft.candidates.map(({ displayName, id }) => ({ label: displayName, detail: "Mã …" + id.slice(-4), choiceId: id, kind: "choose" })),
            reply: `Bạn muốn thêm ${draft.candidates.map(({ displayName }) => displayName).join(" hay ")}?` };
        }
        answer = draft;
      } else if (isWorkspaceTool(call.name)) {
        const workspace = await runWorkspaceTool(call.name, args, actor.id, turn.turnId, timeZone,
          activeDraft);
        const { data, ...resultFields } = workspace;
        if (workspace.action || workspace.draftPatch || workspace.receiptImageRequest || call.name === "explain_balance") return resultFields;
        result = resultFields;
        answer = workspace;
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
