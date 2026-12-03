import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PNG } from "pngjs";

const testDatabaseUrl = process.env.PAYMATES_TEST_DATABASE_URL;
assert.ok(testDatabaseUrl, "Set PAYMATES_TEST_DATABASE_URL to a disposable PostgreSQL database.");
process.env.DATABASE_URL = testDatabaseUrl;
process.env.OPENAI_API_KEY = "test-openai-token";
process.env.ZALO_BOT_TOKEN = "test-bot-token";
process.env.ZALO_WEBHOOK_SECRET = "test-webhook-secret";
process.env.INTEGRATION_FUNCTION_NAME = "";
process.env.API_WEB_ORIGIN = "https://paymates.example.test";

const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/lib/prisma.js");
after(() => prisma.$disconnect());

function post(path: string, body: object, accessToken?: string, secret?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (secret) headers.set("X-Bot-Api-Secret-Token", secret);
  return app.request(`/api/v1${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

async function register(displayName: string) {
  const response = await post("/auth/register", {
    displayName,
    email: `${randomUUID()}@example.test`,
    password: "test-zalo-password",
    acceptedTerms: true,
  });
  assert.equal(response.status, 201);
  return response.json();
}

test("the organizer links a private Zalo chat once and sends a reminder only on provider confirmation", async (t) => {
  const owner = await register("Zalo Organizer");
  const guest = await register("Other Account");
  const contact = await post("/people", { displayName: "Zalo Recipient" }, owner.accessToken);
  assert.equal(contact.status, 201);
  const member = await contact.json();
  const created = await post("/activities", {
    title: "Zalo Activity", personIds: [member.id], receipts: [{ title: "Bữa ăn", amount: 100000 }],
  }, owner.accessToken);
  assert.equal(created.status, 201);
  const activity = await created.json();
  const text = "Nhắc thanh toán — https://paymates.example.test/p/activity?payer=recipient";
  const reminder = { activityId: activity.id, memberId: member.id, text };
  const issueCode = (token: string) => post("/zalo/link-code", { personId: member.id }, token);
  const deliver = (command: string, chatId: string, chatType = "PRIVATE", secret = process.env.ZALO_WEBHOOK_SECRET) =>
    post("/zalo/webhook", {
      event_name: "message.text.received",
      message: { from: { id: chatId, is_bot: false }, chat: { id: chatId, chat_type: chatType }, text: command },
    }, undefined, secret);

  assert.equal((await issueCode(guest.accessToken)).status, 404);
  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 422);
  const expired = await issueCode(owner.accessToken);
  assert.equal(expired.status, 201);
  const expiredCommand = (await expired.json()).command;
  await prisma.person.update({ where: { id: member.id }, data: { zaloLinkExpiresAt: new Date(0) } });
  const chatId = `private-${randomUUID()}`;
  assert.equal((await deliver(expiredCommand, chatId)).status, 200);
  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 422);

  const issued = await issueCode(owner.accessToken);
  assert.equal(issued.status, 201);
  assert.equal(issued.headers.get("Cache-Control"), "no-store");
  const { command } = await issued.json();
  assert.equal((await deliver(command, chatId, "PRIVATE", "incorrect-secret")).status, 401);
  assert.equal((await deliver(command, chatId, "GROUP")).status, 200);
  assert.equal((await deliver(`link ${member.id}`, chatId)).status, 200);
  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 422);
  assert.equal((await deliver(command, chatId)).status, 200);
  assert.equal((await deliver(command, `other-${randomUUID()}`)).status, 200);
  assert.equal((await issueCode(owner.accessToken)).status, 409);

  const activityPath = `/api/v1/activities/${activity.id}`;
  const detail = await (await app.request(activityPath, { headers: { Authorization: `Bearer ${owner.accessToken}` } })).json();
  const publicDetail = await (await app.request(activityPath)).json();
  assert.equal(detail.members.find((item: { id: string }) => item.id === member.id).zaloLinked, true);
  assert.equal(publicDetail.members.find((item: { id: string }) => item.id === member.id).zaloLinked, undefined);
  assert.equal((await post("/zalo/send-reminder", reminder, guest.accessToken)).status, 404);

  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 409);
  assert.equal((await post(`/activities/${activity.id}/finish`, {}, owner.accessToken)).status, 200);
  let providerResponse = () => new Response("{}", { status: 200 });
  const provider = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://bot-api.zaloplatforms.com/bottest-bot-token/sendMessage");
    assert.deepEqual(JSON.parse(String(init.body)), { chat_id: chatId, text });
    return providerResponse();
  });
  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 502);
  providerResponse = () => Response.json({ ok: false, error_code: 429 });
  assert.equal((await post("/zalo/send-reminder", reminder, owner.accessToken)).status, 429);
  providerResponse = () => Response.json({ ok: true, result: { message_id: "zalo-message" } });
  const sent = await post("/zalo/send-reminder", reminder, owner.accessToken);
  assert.equal(sent.status, 200);
  assert.equal((await sent.json()).memberId, member.id);
  assert.equal(provider.mock.callCount(), 3);
});

test("group reminders require a current preview and call Zalo once per request", async (t) => {
  const owner = await register("Group Organizer");
  const guest = await register("Other Organizer");
  const title = "Zalo Group Activity";
  const contact = await post("/people", { displayName: "Group recipient" }, owner.accessToken);
  assert.equal(contact.status, 201);
  const { id: memberId } = await contact.json();
  const activityResponse = await post("/activities", {
    title, personIds: [memberId], receipts: [{ title: "Bữa ăn", amount: 100000 }],
  }, owner.accessToken);
  assert.equal(activityResponse.status, 201);
  const { id } = await activityResponse.json();
  const groupPath = `/zalo/activities/${id}`;
  const activityPath = `/api/v1/activities/${id}`;
  const groupView = async () => (await (await app.request(activityPath, {
    headers: { Authorization: `Bearer ${owner.accessToken}` },
  })).json()).zaloGroup;
  const issue = async () => {
    const response = await post(`${groupPath}/group-link-code`, {}, owner.accessToken);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return (await response.json()).command;
  };
  const groupChatId = `group-${randomUUID()}`;
  const deliver = (command: string, type = "GROUP", chatId = groupChatId, secret = process.env.ZALO_WEBHOOK_SECRET) =>
    post("/zalo/webhook", {
      event_name: "message.text.received",
      message: { from: { is_bot: false }, chat: { id: chatId, chat_type: type }, text: command },
    }, undefined, secret);
  const send = (input: object, token = owner.accessToken) => post(`${groupPath}/group-reminder`, input, token);

  assert.equal((await groupView()).status, "unlinked");
  assert.equal((await post(`${groupPath}/group-link-code`, {}, guest.accessToken)).status, 404);
  const autoIssue = () => post(`${groupPath}/group-link-code`, { onlyIfMissing: true }, owner.accessToken);
  const attempts = await Promise.all([autoIssue(), autoIssue()]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 409]);
  const expired = (await attempts.find((response) => response.status === 201)!.json()).command;
  await prisma.activity.update({ where: { id }, data: { zaloGroupCodeExpiresAt: new Date(0) } });
  assert.equal((await deliver(expired)).status, 200);
  assert.equal((await groupView()).status, "unlinked");

  const command = await issue();
  const alreadyPending = await autoIssue();
  assert.equal(alreadyPending.status, 409);
  assert.equal((await alreadyPending.json()).code, "ZALO_GROUP_CODE_EXISTS");
  assert.equal((await deliver(command, "GROUP", groupChatId, "wrong-secret")).status, 401);
  assert.equal((await deliver(command, "PRIVATE")).status, 200);
  assert.equal((await groupView()).status, "pending");
  assert.equal((await deliver(`@Bot PayMates ${command}`)).status, 200);
  assert.equal((await deliver(command, "GROUP", `different-${randomUUID()}`)).status, 200);
  const preview = await groupView();
  assert.equal(preview.status, "linked");
  assert.equal(preview.text, [
    `Chào cả nhóm! Chi phí cho “${title}” đã được tổng hợp trên PayMates.`,
    "Mọi người xem phần thanh toán của mình ở đường dẫn bên dưới nhé. Cảm ơn cả nhóm!",
    `https://paymates.example.test/p/${id}`,
  ].join("\n"));
  assert.equal(preview.chatId, undefined);
  assert.equal((await (await app.request(activityPath)).json()).zaloGroup, undefined);
  const request = { requestId: randomUUID(), linkId: preview.linkId, previewHash: preview.previewHash };
  assert.equal((await send(request, guest.accessToken)).status, 404);
  assert.equal((await send(request)).status, 409);
  assert.equal((await post(`/activities/${id}/finish`, {}, owner.accessToken)).status, 200);
  assert.equal((await post(`${groupPath}/group-unlink`, { linkId: request.linkId }, guest.accessToken)).status, 404);
  await prisma.activity.update({ where: { id }, data: { title: "Updated group title" } });
  assert.equal((await send(request)).status, 409);
  const updated = await groupView();
  request.previewHash = updated.previewHash;

  const providerStarted = Promise.withResolvers<void>();
  const releaseProvider = Promise.withResolvers<void>();
  let providerResponse = async () => {
    providerStarted.resolve();
    await releaseProvider.promise;
    return Response.json({ ok: true, result: { message_id: "group-message" } });
  };
  const provider = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init.body)), { chat_id: groupChatId, text: updated.text });
    return providerResponse();
  });
  const first = send(request);
  await Promise.race([first, providerStarted.promise]);
  try {
    assert.equal((await send(request)).status, 202);
  } finally {
    releaseProvider.resolve();
  }
  assert.deepEqual(await (await first).json(), { status: "sent", messageId: "group-message" });
  assert.deepEqual(await (await send(request)).json(), { status: "sent", messageId: "group-message" });
  assert.equal(provider.mock.callCount(), 1);

  providerResponse = async () => { throw new Error("network timed out"); };
  const uncertain = { ...request, requestId: randomUUID() };
  assert.deepEqual(await (await send(uncertain)).json(), { status: "unconfirmed" });
  assert.deepEqual(await (await send(uncertain)).json(), { status: "unconfirmed" });
  assert.equal(provider.mock.callCount(), 2);

  assert.equal((await post(`${groupPath}/group-unlink`, { linkId: request.linkId }, owner.accessToken)).status, 200);
  assert.equal((await groupView()).status, "unlinked");
  assert.equal((await deliver(await issue(), "GROUP", `new-${randomUUID()}`)).status, 200);
  assert.equal((await send({ ...request, requestId: randomUUID() })).status, 409);
  assert.equal(provider.mock.callCount(), 2);
});

test("a reviewed batch reports partial delivery and replay never resends a dispatched recipient", async (t) => {
  const owner = await register("Batch Owner");
  const outsider = await register("Outside Workspace");
  const memberIds = [];
  for (const displayName of ["Bình", "Lan", "Kiệt"]) {
    const response = await post("/people", { displayName }, owner.accessToken);
    assert.equal(response.status, 201);
    memberIds.push((await response.json()).id);
  }
  for (const [index, id] of memberIds.entries()) {
    await prisma.person.update({ where: { id }, data: { zaloChatId: `batch-${index}-${randomUUID()}` } });
  }
  const create = await post("/activities", {
    title: "Batch reminders", personIds: memberIds, receipts: [{ title: "Bữa trưa", amount: 40000 }],
  }, owner.accessToken);
  assert.equal(create.status, 201);
  const { id: activityId } = await create.json();
  assert.equal((await post(`/activities/${activityId}/finish`, {}, owner.accessToken)).status, 200);
  const path = `/zalo/activities/${activityId}/personal-reminders`;
  assert.equal((await post(path + "/preview", {}, outsider.accessToken)).status, 404);
  const readPreview = async () => {
    const response = await post(path + "/preview", {}, owner.accessToken);
    assert.equal(response.status, 200);
    return response.json();
  };
  const old = await readPreview();
  assert.equal(old.recipients.length, 3);
  assert.equal((await post(`/activities/${activityId}/settlements/mark-paid`, { memberId: memberIds[2] }, owner.accessToken)).status, 200);
  assert.equal((await post(path, { requestId: randomUUID(), previewHash: old.previewHash }, owner.accessToken)).status, 409);
  const { previewHash, recipients } = await readPreview();
  assert.equal(recipients.length, 2);
  const provider = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { chat_id, text } = JSON.parse(String(init.body));
    assert.match(text, /10000|10\.000/);
    return chat_id.startsWith("batch-0")
      ? Response.json({ ok: true, result: { message_id: "received" } })
      : Response.json({ ok: false, error_code: 410 });
  });
  const payload = { requestId: randomUUID(), previewHash };
  const execute = async () => {
    const response = await post(path, payload, owner.accessToken);
    assert.equal(response.status, 202);
    return (await response.json()).deliveries;
  };
  const deliveries = await execute();
  assert.deepEqual(deliveries.map(({ status }: { status: string }) => status).sort(), ["failed", "sent"]);
  assert.deepEqual(await execute(), deliveries);
  assert.equal(provider.mock.callCount(), 2);
  const status = await app.request(`/api/v1${path}/${payload.requestId}`, { headers: { Authorization: `Bearer ${owner.accessToken}` } });
  assert.equal(status.status, 200);
  assert.deepEqual((await status.json()).deliveries, deliveries);
});

test("the assistant closes only on request and keeps the Zalo step separate", async (t) => {
  const owner = await register("Settlement Owner");
  const memberResponse = await post("/people", { displayName: "Bình" }, owner.accessToken);
  assert.equal(memberResponse.status, 201);
  const member = await memberResponse.json();
  const created = await post("/activities", {
    title: "Đà Lạt", personIds: [member.id], receipts: [{ title: "Bữa ăn", amount: 180000 }],
  }, owner.accessToken);
  assert.equal(created.status, 201);
  const activity = await created.json();
  const path = `/activities/${activity.id}`;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const { input } = JSON.parse(String(init.body));
    if (input.some(({ type }: { type?: string }) => type === "function_call_output")) return Response.json({ output: [] });
    const text = input.at(-1).content;
    const recipient = { channel: "qr", memberId: member.id, text: null };
    const selected = text.startsWith("Xem")
      ? { name: "get_settlement", args: { activityId: activity.id } }
      : text.startsWith("Gửi")
        ? { name: "prepare_reminders", args: { activityId: activity.id, ...recipient } }
        : { name: "finish_activity", args: { activityId: activity.id, delivery: recipient } };
    return Response.json({ output: [{
      type: "function_call", name: selected.name, call_id: "settlement", arguments: JSON.stringify(selected.args),
    }] });
  });

  const ask = async (text: string) => {
    const response = await post("/ai/assistant/turn", {
      sessionId: randomUUID(), turnId: randomUUID(), kind: "message", entryIntent: "assistant",
      timeZone: "Asia/Ho_Chi_Minh", text, history: [], visibleActivityId: activity.id,
    }, owner.accessToken);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await ask("Xem bảng quyết toán Đà Lạt")).action, undefined);
  assert.equal((await ask("Gửi QR Zalo riêng cho Bình")).action, undefined);
  const { action } = await ask("Kết thúc Đà Lạt rồi gửi QR Zalo riêng cho Bình.");
  assert.equal(action.kind, "finish_activity");
  assert.equal(action.afterFinish.includeQr, true);
  assert.equal(action.afterFinish.memberId, member.id);
  const detail = await app.request(`/api/v1${path}`).then((res) => res.json());
  assert.equal(detail.status, "active");
  const receipt = detail.invoices[0];
  const changed = await app.request(`/api/v1/receipts/${receipt.id}`, { method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amount: 200000 }),
  });
  assert.equal(changed.status, 200);
  const finished = await post(path + "/finish", {}, owner.accessToken);
  assert.equal(finished.status, 200);
  assert.equal((await finished.json()).paymentReady, true);
  const summary = await app.request(`/api/v1${path}/summary`).then((res) => res.json());
  assert.equal(summary.status, "SETTLEMENT");
  assert.equal(summary.totalCost, 200000);
});

test("QR reminders show the exact recipient preview and deliver one private PNG per confirmed request", {
  skip: !process.env.RECEIPT_IMAGE_BUCKET,
}, async (t) => {
  const owner = await register("QR Owner");
  const person = await post("/people", { displayName: "Bình" }, owner.accessToken).then((res) => res.json());
  await prisma.person.update({ where: { id: person.id }, data: { zaloChatId: `private-${randomUUID()}` } });
  const activity = await post("/activities", {
    title: "Quyết toán VietQR", personIds: [person.id], receipts: [{ title: "Bữa ăn", amount: 180000 }],
  }, owner.accessToken).then((res) => res.json());
  const path = `/zalo/activities/${activity.id}/personal-reminders`;
  const request = { memberId: person.id, includeQr: true };
  assert.equal((await post(path + "/preview", request, owner.accessToken)).status, 409);
  assert.equal((await post(`/activities/${activity.id}/finish`, {}, owner.accessToken)).status, 200);
  const missingBank = await post(path + "/preview", request, owner.accessToken);
  assert.equal(missingBank.status, 409);
  assert.equal((await missingBank.json()).code, "QR_NOT_READY");
  await prisma.activity.update({ where: { id: activity.id }, data: { bankName: "MBBank", bankAccount: "123456789", bankHolder: "NGUYEN VAN A" } });

  async function reviewed() {
    const response = await post(path + "/preview", request, owner.accessToken);
    assert.equal(response.status, 200);
    return response.json();
  }
  const before = await reviewed();
  assert.equal(before.recipients.length, 1);
  assert.equal(before.recipients[0].amount, 90000);
  assert.match(before.recipients[0].qrPayload, /540590000/);
  assert.match(before.recipients[0].text, new RegExp(`payer=${person.id}`));

  const realFetch = globalThis.fetch;
  const provider = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://bot-api.zaloplatforms.com/bottest-bot-token/sendPhoto");
    const { chat_id, photo, caption } = JSON.parse(String(init.body));
    assert.match(chat_id, /^private-/);
    assert.match(photo, /payment-qr\/.+\.png\?/);
    assert.match(caption, new RegExp(`payer=${person.id}`));
    assert.match(caption, /90\.000/);
    const image = await realFetch(photo);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("Content-Type"), "image/png");
    const decoded = PNG.sync.read(Buffer.from(await image.arrayBuffer()));
    assert.equal(decoded.height, decoded.width);
    assert.ok(decoded.width >= 240);
    return Response.json({ ok: true, result: { message_id: "vietqr-confirmed" } });
  });

  await prisma.activity.update({ where: { id: activity.id }, data: { bankAccount: "987654321" } });
  assert.equal((await post(path, { ...request, requestId: randomUUID(), previewHash: before.previewHash }, owner.accessToken)).status, 409);
  assert.equal(provider.mock.callCount(), 0);
  const next = await reviewed();
  assert.notEqual(next.recipients[0].qrPayload, before.recipients[0].qrPayload);
  const confirmed = { ...request, requestId: randomUUID(), previewHash: next.previewHash };
  const first = await post(path, confirmed, owner.accessToken);
  assert.equal(first.status, 202);
  const delivered = await first.json();
  assert.deepEqual(delivered.deliveries, [{ memberId: person.id, name: "Bình", status: "sent" }]);
  const retry = await post(path, confirmed, owner.accessToken);
  assert.equal(retry.status, 202);
  assert.deepEqual(await retry.json(), delivered);
  assert.equal(provider.mock.callCount(), 1);
});
