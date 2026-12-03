import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const testDatabaseUrl = process.env.PAYMATES_TEST_DATABASE_URL;
assert.ok(testDatabaseUrl, "Set PAYMATES_TEST_DATABASE_URL to a disposable PostgreSQL database.");
process.env.DATABASE_URL = testDatabaseUrl;
process.env.API_WEB_ORIGIN = "https://preview.example.test";
process.env.OPENAI_API_KEY = "test-key";
process.env.INTEGRATION_FUNCTION_NAME = "";

const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/lib/prisma.js");
after(() => prisma.$disconnect());

function call(path: string, method = "GET", accessToken?: string, data?: object) {
  const headers = new Headers();
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (data) headers.set("Content-Type", "application/json");
  return app.request(`/api/v1${path}`, { method, headers, body: data ? JSON.stringify(data) : undefined });
}

async function json(response: Response, status: number) {
  assert.equal(response.status, status);
  return response.json();
}

test("public settlement uses item shares and stops requesting amounts already received", async () => {
  const password = "preview-vietqr-password";
  const owner = await json(await call("/auth/register", "POST", undefined, { email: `${randomUUID()}@example.test`, password, displayName: "Settlement Owner", acceptedTerms: true }), 201);
  const outsider = await json(await call("/auth/register", "POST", undefined, { email: `${randomUUID()}@example.test`, password, displayName: "Outsider", acceptedTerms: true }), 201);
  const member = await json(await call("/people", "POST", owner.accessToken, { displayName: "Payer" }), 201);
  const activity = await json(await call("/activities", "POST", owner.accessToken, {
    title: "Settlement QR Test", personIds: [member.id],
    receipts: [
      { title: "Unequal invoice", amount: 100001, participantIds: [owner.person.id, member.id], items: [
        { name: "Organizer's item", amount: 63000, participantIds: [owner.person.id] },
        { name: "Member's item", amount: 37001, participantIds: [member.id] },
      ] },
      { title: "Member paid directly", amount: 101, payerId: member.id, participantIds: [member.id] },
    ],
  }), 201);
  const path = `/activities/${activity.id}`;
  const bank = { bankName: "Techcombank", bankAccount: "00123456789", bankHolder: "SETTLEMENT OWNER" };
  assert.equal((await call(path, "PATCH", outsider.accessToken, bank)).status, 404);
  await json(await call(path, "PATCH", owner.accessToken, bank), 200);
  const detail = await json(await call(path), 200);
  assert.equal(detail.bankAccount, bank.bankAccount);
  assert.equal(detail.canManagePaymentAccount, undefined);
  const summary = async () => json(await call(`${path}/summary`), 200);
  const payable = (response: { members: Array<{ id: string; amountDue: number }> }) => response.members.find((item) => item.id === member.id)?.amountDue;
  const initial = await summary();
  assert.equal(initial.paymentReady, true);
  assert.equal(initial.totalCost, 100102);
  assert.equal(initial.members.find(({ id }: { id: string }) => id === owner.person.id).advancePaid, 100001);
  assert.equal(initial.members.find(({ id }: { id: string }) => id === member.id).advancePaid, 101);
  assert.equal(payable(initial), 37001);

  const partial = await json(await call(`${path}/settlements/send`, "POST", owner.accessToken, { debtorId: member.id, creditorId: owner.person.id, amount: 7000 }), 201);
  assert.equal((await summary()).members.find(({ id }: { id: string }) => id === member.id).amountPaid, 0);
  await json(await call(`/settlements/${partial.id}/repayments`, "POST", owner.accessToken), 200);
  const afterPartial = await summary();
  assert.equal(payable(afterPartial), 30001);
  assert.equal(afterPartial.members.find(({ id }: { id: string }) => id === member.id).amountPaid, 7000);
  const confirm = (token: string) => call(`${path}/settlements/mark-paid`, "POST", token, { memberId: member.id });
  assert.equal((await confirm(outsider.accessToken)).status, 404);
  const responses = await Promise.all([confirm(owner.accessToken), confirm(owner.accessToken)]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(payable(await summary()), 0);
  const records = await prisma.settlement.findMany({ where: { activityId: activity.id, debtorId: member.id, status: "PAID" } });
  assert.deepEqual(records.map((item) => item.amount).sort((a, b) => a - b), [7000, 30001]);

  const draft = await json(await call(`${path}/receipts`, "POST", owner.accessToken, { title: "Unapproved receipt", amount: 1000, status: "CLARIFICATION", participantIds: [member.id] }), 201);
  assert.ok(draft.id);
  assert.equal((await summary()).paymentReady, false);
  assert.equal((await confirm(owner.accessToken)).status, 409);
});

test("public preview accepts browser login and keeps workspace data scoped to the session", async () => {
  const preflight = await app.request("/api/v1/auth/login", {
    method: "OPTIONS",
    headers: {
      Origin: process.env.API_WEB_ORIGIN!,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type"
    }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), process.env.API_WEB_ORIGIN);
  assert.equal((await call("/people")).status, 401);

  const password = "preview-test-password";
  const email = `${randomUUID()}@example.test`;
  const ownerRegistration = await json(await call("/auth/register", "POST", undefined, { email, password, displayName: "Preview Organizer", acceptedTerms: true }), 201);
  const owner = await json(await call("/auth/login", "POST", undefined, { email, password }), 200);
  const guest = await json(await call("/auth/register", "POST", undefined, { email: `${randomUUID()}@example.test`, password, displayName: "Another Organizer", acceptedTerms: true }), 201);
  const invitee = await json(await call("/people", "POST", owner.accessToken, { displayName: "Example Contact", phone: "5550100" }), 201);
  const group = await json(await call("/groups", "POST", owner.accessToken, { name: "Preview Group", memberNames: [invitee.displayName] }), 201);
  const activity = await json(await call("/activities", "POST", owner.accessToken, {
    title: "Preview Activity",
    groupId: group.id,
    personIds: [invitee.id],
    receipts: [{ title: "Preview Receipt", amount: 1000, participantIds: [invitee.id], note: "Private receipt note" }]
  }), 201);

  const directory = await json(await call("/people", "GET", guest.accessToken), 200);
  assert.deepEqual(directory.items.map((person: { id: string }) => person.id), [guest.person.id]);
  assert.equal((await call(`/people/${invitee.id}`, "PATCH", guest.accessToken, { displayName: "Other name" })).status, 404);
  assert.equal((await call(`/groups/${group.id}`, "PATCH", guest.accessToken, { name: "Other group" })).status, 404);
  assert.equal((await call(`/activities/${activity.id}`, "PATCH", guest.accessToken, { title: "Overwrite activity" })).status, 404);
  assert.equal((await call(`/activities/${activity.id}/receipts`, "GET", guest.accessToken)).status, 404);
  const detail = await json(await call(`/activities/${activity.id}`, "GET", owner.accessToken), 200);
  assert.equal(detail.invoices[0].note, "Private receipt note");
  assert.equal((await call(`/receipts/${detail.invoices[0].id}`, "PATCH", guest.accessToken, { title: "Other receipt" })).status, 404);

  const sharedDetail = await json(await call(`/activities/${activity.id}`), 200);
  const sharedSummary = await json(await call(`/activities/${activity.id}/summary`), 200);
  const signedInGuestView = await json(await call(`/activities/${activity.id}`, "GET", guest.accessToken), 200);
  assert.deepEqual(signedInGuestView, sharedDetail);
  assert.equal(sharedDetail.title, activity.title);
  assert.equal(sharedSummary.totalCost, 1000);
  assert.equal(sharedDetail.organizer.email, undefined);
  assert.equal(sharedDetail.members.find((member: { id: string }) => member.id === invitee.id).phone, undefined);
  assert.equal(sharedDetail.invoices[0].note, undefined);

  const refresh = () => call("/auth/refresh", "POST", undefined, { refreshToken: ownerRegistration.refreshToken });
  const rotations = await Promise.all([refresh(), refresh()]);
  const [refreshed, parallelRefresh] = await Promise.all(rotations.map((result) => json(result, 200)));
  assert.equal(parallelRefresh.accessToken, refreshed.accessToken);
  assert.equal((await call("/me", "GET", ownerRegistration.accessToken)).status, 401);
  assert.equal((await call("/me", "GET", refreshed.accessToken)).status, 200);
  assert.equal((await call("/auth/logout", "POST", refreshed.accessToken, { refreshToken: refreshed.refreshToken })).status, 204);
  assert.equal((await call("/me", "GET", refreshed.accessToken)).status, 401);
});

test("retrying an AI confirmation creates each activity, contact and receipt once", async () => {
  const owner = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: "ai-confirmation-password",
    displayName: "AI Activity Owner", acceptedTerms: true,
  }), 201);
  const i = {
    clientRequestId: randomUUID(), title: "Đà Lạt",
    personIds: [owner.person.id], newMemberNames: ["Lan"],
  };
  const create = (input: typeof i, status: number) =>
    call("/activities", "POST", owner.accessToken, input).then((r) => json(r, status));
  const [activity, retry] = await Promise.all([create(i, 201), create(i, 201)]);
  assert.equal(retry.id, activity.id);
  const workspacePeople = await json(await call("/people", "GET", owner.accessToken), 200);
  const people = workspacePeople.items.filter((person: { name: string }) => person.name === "Lan");
  assert.equal(people.length, 1);
  await create({ ...i, title: "Vũng Tàu" }, 409);

  const path = `/activities/${activity.id}/receipts`;
  const invoice = {
    clientRequestId: randomUUID(), title: "Cà phê", amount: 185000,
    payerId: people[0].id, participantIds: [owner.person.id, people[0].id],
  };
  const save = (input: typeof invoice, status: number) =>
    call(path, "POST", owner.accessToken, input).then((r) => json(r, status));
  const [receipt, repeatedReceipt] = await Promise.all([save(invoice, 201), save(invoice, 201)]);
  assert.equal(repeatedReceipt.id, receipt.id);
  await save({ ...invoice, amount: 185001 }, 409);
  const list = await json(await call(path, "GET", owner.accessToken), 200);
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].amount, 185000);
});

test("assistant balance queries exclude activities from another workspace even with a known ID", async (t) => {
  const owner = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Owner", acceptedTerms: true,
  }), 201);
  const outsider = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Outsider", acceptedTerms: true,
  }), 201);
  const member = await json(await call("/people", "POST", owner.accessToken, { displayName: "Private Passenger" }), 201);
  const trip = await json(await call("/activities", "POST", owner.accessToken, {
    title: "Private trip", personIds: [member.id], receipts: [{ title: "Lunch", amount: 40000 }],
  }), 201);

  const toolResults: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const request = JSON.parse(String(init.body));
    const result = request.input.find((item: { type?: string }) => item.type === "function_call_output");
    if (!result) {
      return Response.json({ output: [{ type: "function_call", name: "get_balances", call_id: "balances", arguments: JSON.stringify({
        activityId: trip.id, scope: "unpaid", from: null, until: null,
      }) }] });
    }
    toolResults.push(result.output);
    return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "Mình đã tra cứu." }] }] });
  });

  const query = (token?: string) => call("/ai/assistant/turn", "POST", token, {
    sessionId: randomUUID(), turnId: randomUUID(), kind: "message", entryIntent: "assistant",
    text: "Ai chưa thanh toán?", referencedActivityId: trip.id, timeZone: "Asia/Ho_Chi_Minh", history: [],
  });
  assert.equal((await query()).status, 401);
  const permitted = await json(await query(owner.accessToken), 200);
  assert.equal(permitted.focusId, trip.id);
  assert.ok(permitted.cards.some(({ detail }: { detail: string }) => detail.includes("20.000")));
  const denied = await json(await query(outsider.accessToken), 200);
  assert.deepEqual(denied.cards, []);
  assert.match(toolResults[0], /Private Passenger/);
  assert.deepEqual(JSON.parse(toolResults[1]), { status: "unavailable" });
});

test("a reviewed split cannot overwrite changes made after the preview", async () => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Split Owner", acceptedTerms: true,
  }), 201);
  const member = await json(await call("/people", "POST", accessToken, { displayName: "Member" }), 201);
  const activity = await json(await call("/activities", "POST", accessToken, {
    title: "Split preview", personIds: [member.id],
  }), 201);
  const receipt = await json(await call(`/activities/${activity.id}/receipts`, "POST", accessToken, {
    title: "Taxi", amount: 300000, payerId: person.id, participantIds: [person.id, member.id],
  }), 201);
  const before = await prisma.receipt.findUniqueOrThrow({ where: { id: receipt.id } });
  const path = `/receipts/${receipt.id}`;
  // Ensure a distinct revision even when both operations run in the same millisecond.
  await prisma.receipt.update({ where: { id: receipt.id }, data: { amount: 350000, updatedAt: new Date(+before.updatedAt + 1) } });
  await json(await call(path, "PATCH", accessToken, {
    participantIds: [person.id], expectedUpdatedAt: before.updatedAt.toISOString(),
  }), 409);

  const current = await prisma.receipt.findUniqueOrThrow({ where: { id: receipt.id }, include: { participants: true } });
  assert.equal(current.amount, 350000);
  assert.equal(current.participants.length, 2);
  await json(await call(path, "PATCH", accessToken, {
    participantIds: [member.id], expectedUpdatedAt: current.updatedAt.toISOString(),
  }), 200);
  const updated = await prisma.receipt.findUniqueOrThrow({ where: { id: receipt.id }, include: { participants: true } });
  assert.deepEqual(updated.participants.map(({ personId }) => personId), [member.id]);
});
