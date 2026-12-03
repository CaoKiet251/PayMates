import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const testDatabaseUrl = process.env.PAYMATES_TEST_DATABASE_URL;
assert.ok(testDatabaseUrl, "Set PAYMATES_TEST_DATABASE_URL to a disposable PostgreSQL database.");
process.env.DATABASE_URL = testDatabaseUrl;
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
  const created = await post("/activities", { title: "Zalo Activity", personIds: [member.id] }, owner.accessToken);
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
  const activityResponse = await post("/activities", { title }, owner.accessToken);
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
  assert.equal(preview.text, `PayMates · Quyết toán ${title}\nMọi người xem bảng quyết toán và phần thanh toán của mình tại https://paymates.example.test/p/${id}`);
  assert.equal(preview.chatId, undefined);
  assert.equal((await (await app.request(activityPath)).json()).zaloGroup, undefined);
  const request = { requestId: randomUUID(), linkId: preview.linkId, previewHash: preview.previewHash };
  assert.equal((await send(request, guest.accessToken)).status, 404);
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
