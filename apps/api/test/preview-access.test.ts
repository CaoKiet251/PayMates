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

test("finishing an activity locks receipts and starts settlement after the remaining draft is approved", async () => {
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
      { title: "Member paid directly", amount: 101, payerId: member.id, participantIds: [member.id], status: "CLARIFICATION" },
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
  assert.equal(initial.paymentReady, false);
  assert.equal(initial.totalCost, 100102);
  assert.equal(initial.members.find(({ id }: { id: string }) => id === owner.person.id).advancePaid, 100001);
  assert.equal(initial.members.find(({ id }: { id: string }) => id === member.id).advancePaid, 101);
  assert.equal(payable(initial), 37001);

  const confirm = (token: string) => call(`${path}/settlements/mark-paid`, "POST", token, { memberId: member.id });
  const send = () => call(`${path}/settlements/send`, "POST", owner.accessToken, { debtorId: member.id, creditorId: owner.person.id, amount: 7000 });
  assert.equal((await confirm(owner.accessToken)).status, 409);
  assert.equal((await send()).status, 409);
  const finish = (token: string) => call(`${path}/finish`, "POST", token);
  assert.equal((await finish(outsider.accessToken)).status, 404);
  const finished = await json(await finish(owner.accessToken), 200);
  assert.equal(finished.status, "settlement");
  assert.equal((await json(await finish(owner.accessToken), 200)).status, "settlement");
  assert.equal((await summary()).paymentReady, false);
  assert.equal((await send()).status, 409);
  assert.equal((await call(`${path}/receipts`, "POST", owner.accessToken, {
    title: "Late receipt", amount: 1000, participantIds: [member.id], payerId: owner.person.id, clientRequestId: randomUUID(),
  })).status, 409);
  assert.equal((await call(path, "PATCH", owner.accessToken, { status: "ACTIVE" })).status, 422);
  const draft = detail.invoices.find((item: { status: string }) => item.status === "clarification");
  await json(await call(`/receipts/${draft.id}`, "PATCH", owner.accessToken, { status: "APPROVED" }), 200);
  assert.equal((await summary()).paymentReady, true);
  assert.equal((await call(`/receipts/${draft.id}`, "PATCH", owner.accessToken, { amount: 2000 })).status, 409);
  const partial = await json(await send(), 201);
  assert.equal((await summary()).members.find(({ id }: { id: string }) => id === member.id).amountPaid, 0);
  await json(await call(`/settlements/${partial.id}/repayments`, "POST", owner.accessToken), 200);
  const afterPartial = await summary();
  assert.equal(payable(afterPartial), 30001);
  assert.equal(afterPartial.members.find(({ id }: { id: string }) => id === member.id).amountPaid, 7000);
  assert.equal((await confirm(outsider.accessToken)).status, 404);
  const responses = await Promise.all([confirm(owner.accessToken), confirm(owner.accessToken)]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(payable(await summary()), 0);
  const records = await prisma.settlement.findMany({ where: { activityId: activity.id, debtorId: member.id, status: "PAID" } });
  assert.deepEqual(records.map((item) => item.amount).sort((a, b) => a - b), [7000, 30001]);

  assert.equal((await json(await call(path), 200)).status, "completed");
  assert.equal((await json(await finish(owner.accessToken), 200)).status, "completed");
});

test("the workspace repairs fully paid activities left waiting by older versions", async () => {
  const owner = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Legacy Settlement Owner", acceptedTerms: true,
  }), 201);
  const members = await Promise.all(["Lan", "Bình"].map(async (displayName) =>
    json(await call("/people", "POST", owner.accessToken, { displayName }), 201)));
  const activity = await json(await call("/activities", "POST", owner.accessToken, {
    title: "Legacy settlement", personIds: members.map((member) => member.id), receipts: [{ title: "Lunch", amount: 90000 }],
  }), 201);
  const path = `/activities/${activity.id}`;
  await json(await call(`${path}/finish`, "POST", owner.accessToken), 200);
  await json(await call(`${path}/settlements/mark-paid`, "POST", owner.accessToken, { memberId: members[0].id }), 200);
  const list = () => call("/activities", "GET", owner.accessToken).then((response) => json(response, 200));
  const listedStatus = (response: { items: Array<{ id: string; status: string }> }) =>
    response.items.find((item) => item.id === activity.id)?.status;
  assert.equal(listedStatus(await list()), "settlement");

  // Older versions could store the last payment without updating the activity.
  await prisma.settlement.create({
    data: { activityId: activity.id, debtorId: members[1].id, creditorId: owner.person.id, amount: 30000, status: "PAID", paidAt: new Date() },
  });
  assert.equal(listedStatus(await list()), "completed");
  assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } })).status, "COMPLETED");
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
  for (const path of [`/activities/${activity.id}`, `/activities/${activity.id}/summary`]) {
    const workspace = path + "?view=workspace";
    assert.equal((await call(workspace, "GET", ownerRegistration.accessToken)).status, 401);
    assert.equal((await call(workspace, "GET", guest.accessToken)).status, 404);
    assert.equal((await call(path, "GET", ownerRegistration.accessToken)).status, 200);
  }
  const restoredDetail = await json(await call(`/activities/${activity.id}?view=workspace`, "GET", refreshed.accessToken), 200);
  assert.equal(restoredDetail.canManagePaymentAccount, true);
  assert.equal((await call(`/activities/${activity.id}/summary?view=workspace`, "GET", refreshed.accessToken)).status, 200);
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

test("an itemized receipt retains its item IDs on edit and reports the same shares through settlement", async () => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Receipt Owner", acceptedTerms: true,
  }), 201);
  const lan = await json(await call("/people", "POST", accessToken, { displayName: "Lan" }), 201);
  const trip = await json(await call("/activities", "POST", accessToken, { title: "Itemized receipt", personIds: [lan.id] }), 201);
  const path = `/activities/${trip.id}/receipts`;
  const input = {
    clientRequestId: randomUUID(), title: "Hóa đơn tối", merchantName: "Quán Đà Lạt",
    amount: 30001, payerId: person.id, participantIds: [person.id, lan.id],
    items: [
      { name: "Lẩu", amount: 20001, participantIds: [person.id, lan.id] },
      { name: "Bia", amount: 10000, participantIds: [lan.id] },
    ],
  };
  await json(await call(path, "POST", accessToken, { ...input, amount: 30000 }), 422);
  const bill = await json(await call(path, "POST", accessToken, input), 201);
  const edit = {
    clientRequestId: randomUUID(), expectedUpdatedAt: bill.updatedAt,
    itemAllocations: [{ itemId: bill.items.find(({ name }: { name: string }) => name === "Bia").id, participantIds: [person.id] }],
  };
  const edited = await json(await call(`/receipts/${bill.id}`, "PATCH", accessToken, edit), 200);
  assert.deepEqual(edited.items.map(({ id }: { id: string }) => id).sort(), bill.items.map(({ id }: { id: string }) => id).sort());
  const repeated = await json(await call(`/receipts/${bill.id}`, "PATCH", accessToken, edit), 200);
  assert.deepEqual(repeated, edited);
  await json(await call(`/activities/${trip.id}/finish`, "POST", accessToken), 200);
  const summaryPath = `/activities/${trip.id}/summary?memberId=${lan.id}`;
  const before = await json(await call(summaryPath), 200);
  const due = person.id.localeCompare(lan.id) > 0 ? 10001 : 10000;
  assert.equal(before.breakdown.length, 1);
  assert.equal(before.breakdown[0].share, due);
  const mark = { memberId: lan.id, clientRequestId: randomUUID(), expectedAmountDue: due };
  const markPath = `/activities/${trip.id}/settlements/mark-paid`;
  const stale = await json(await call(markPath, "POST", accessToken, { ...mark, expectedAmountDue: due + 1 }), 409);
  assert.equal(stale.amountDue, due);
  assert.equal((await json(await call(markPath, "POST", accessToken, mark), 200)).amount, due);
  assert.equal((await json(await call(markPath, "POST", accessToken, mark), 200)).amount, due);
  const afterPayment = await json(await call(summaryPath), 200);
  assert.equal(afterPayment.members.find(({ id }: { id: string }) => id === lan.id).amountPaid, due);
});

test("receipt search matches Vietnamese line items only in authorized activities", async (t) => {
  const account = (displayName: string) => call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName, acceptedTerms: true,
  }).then((response) => json(response, 201));
  const owner = await account("Receipt Finder");
  const outsider = await account("Other Workspace");
  const trip = await json(await call("/activities", "POST", owner.accessToken, {
    title: "Đà Lạt", personIds: [owner.person.id],
    receipts: [{ title: "Hóa đơn", amount: 40000, items: [{ name: "Lẩu nấm", amount: 40000 }] }],
  }), 201);
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    if (!request.input.some((event: { type?: string }) => event.type === "function_call_output")) {
      return Response.json({ output: [{ type: "function_call", name: "find_receipts", call_id: "search", arguments: JSON.stringify({
        query: "lau nam", activityId: trip.id, from: null, until: null, offset: 0,
      }) }] });
    }
    return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "Kết quả tra cứu." }] }] });
  });
  const lookup = (token: string) => call("/ai/assistant/turn", "POST", token, {
    sessionId: randomUUID(), turnId: randomUUID(), kind: "message", entryIntent: "assistant",
    text: "Tìm bill lẩu nấm", timeZone: "Asia/Ho_Chi_Minh", history: [],
  }).then((response) => json(response, 200));
  const mine = await lookup(owner.accessToken);
  assert.equal(mine.cards[0].activityId, trip.id);
  assert.ok(mine.cards[0].receiptId);
  assert.deepEqual((await lookup(outsider.accessToken)).cards, []);
});

test("receipt images attach once and only shared evidence is visible to guests", {
  skip: !process.env.RECEIPT_IMAGE_BUCKET,
}, async () => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Photo Owner", acceptedTerms: true,
  }), 201);
  const trip = await json(await call("/activities", "POST", accessToken, { title: "Receipt images", personIds: [person.id] }), 201);
  const base = `/activities/${trip.id}`;
  const pixels = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=", "base64");
  async function attach(shared: boolean) {
    const uploadId = randomUUID();
    const form = new FormData();
    form.set("uploadId", uploadId);
    form.set("image", new File([pixels], "receipt.png", { type: "image/png" }));
    await json(await app.request(`/api/v1${base}/receipt-images`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body: form }), 201);
    const body = { title: "Bill", amount: 30000, payerId: person.id, participantIds: [person.id], clientRequestId: randomUUID(), uploadId, shareImagePublicly: shared };
    const save = () => call(base + "/receipts", "POST", accessToken, body).then((response) => json(response, 201));
    const receipt = await save();
    assert.equal((await save()).id, receipt.id);
    return receipt.id;
  }
  const shared = await attach(true);
  const onlyWorkspace = await attach(false);
  const publicDetail = await json(await call(base), 200);
  assert.equal(publicDetail.invoices.find(({ id }: { id: string }) => id === shared).hasImage, true);
  assert.equal(publicDetail.invoices.find(({ id }: { id: string }) => id === onlyWorkspace).hasImage, false);
  const { url } = await json(await call(base + `/receipts/${shared}/image`), 200);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pixels);
  assert.equal((await call(base + `/receipts/${onlyWorkspace}/image`)).status, 404);
  assert.equal((await call(base + `/receipts/${onlyWorkspace}/image`, "GET", accessToken)).status, 200);
});

test("assistant itemized drafts carry fixed VND shares into receipt detail and settlement", async (t) => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Lan", acceptedTerms: true,
  }), 201);
  const binh = await json(await call("/people", "POST", accessToken, { displayName: "Bình" }), 201);
  const ids = [person.id, binh.id];
  const trip = await json(await call("/activities", "POST", accessToken, { title: "Bữa tối", personIds: ids }), 201);
  const shares = [{ personId: person.id, amount: 30000 }, { personId: binh.id, amount: 90000 }];
  const toolArgs = {
    activityId: trip.id, title: "Bữa lẩu", amount: null, payerId: person.id,
    participantIds: null, shares: null,
    items: [
      { name: "Lẩu", amount: 200000, participantIds: ids, shares: null },
      { name: "Bia", amount: 120000, participantIds: null, shares },
    ],
  };
  t.mock.method(globalThis, "fetch", async () => Response.json({
    output: [{ type: "function_call", name: "open_receipt_draft", call_id: "itemized", arguments: JSON.stringify(toolArgs) }],
  }));
  const draft = await json(await call("/ai/assistant/turn", "POST", accessToken, {
    sessionId: randomUUID(), turnId: randomUUID(), kind: "message", entryIntent: "assistant",
    text: "Lan trả, lẩu 200 nghìn chia đều, bia 120 nghìn Lan 30 nghìn Bình 90 nghìn",
    visibleActivityId: trip.id, timeZone: "Asia/Ho_Chi_Minh", history: [],
  }), 200);
  assert.equal(draft.draftPatch.amount, undefined);
  assert.deepEqual(draft.draftPatch.items[1].shares, shares);
  assert.deepEqual(draft.draftPatch.items[1].participantIds, ids);

  const path = `/activities/${trip.id}/receipts`;
  const expense = {
    clientRequestId: randomUUID(), title: draft.draftPatch.title, amount: 320000, payerId: person.id, participantIds: ids,
    items: draft.draftPatch.items,
  };
  await json(await call(path, "POST", accessToken, {
    ...expense, items: [expense.items[0], { ...expense.items[1], shares: shares.slice(0, 1) }],
  }), 422);
  await json(await call(path, "POST", accessToken, {
    ...expense, items: [expense.items[0], { ...expense.items[1], shares: [{ ...shares[0], amount: 20000 }, shares[1]] }],
  }), 422);
  const bill = await json(await call(path, "POST", accessToken, expense), 201);
  const setWhole = { title: "Taxi", amount: 100000, payerId: person.id, participantIds: ids, shares: [
    { personId: person.id, amount: 65000 }, { personId: binh.id, amount: 35000 },
  ] };
  const taxi = await json(await call(path, "POST", accessToken, setWhole), 201);
  const summary = () => call(`/activities/${trip.id}/summary?memberId=${binh.id}`).then((response) => json(response, 200));
  const readShare = (result: any, item: string) => result.breakdown.find(({ name }: { name: string }) => name === item)?.share;
  const before = await summary();
  assert.equal(readShare(before, "Lẩu"), 100000);
  assert.equal(readShare(before, "Bia"), 90000);
  assert.equal(readShare(before, "Taxi"), 35000);
  assert.equal(before.members.find(({ id }: { id: string }) => id === binh.id).amountDue, 225000);
  const detail = await json(await call(`/activities/${trip.id}`), 200);
  assert.equal(detail.invoices.find(({ id }: { id: string }) => id === taxi.id).shares.find(({ personId }: { personId: string }) => personId === binh.id).amount, 35000);
  await json(await call(`/receipts/${taxi.id}`, "PATCH", accessToken, { amount: 90000 }), 422);

  const lau = bill.items.find(({ name }: { name: string }) => name === "Lẩu");
  await json(await call(`/receipts/${bill.id}`, "PATCH", accessToken, {
    expectedUpdatedAt: bill.updatedAt, itemAllocations: [{ itemId: lau.id, participantIds: [person.id] }],
  }), 200);
  const afterEdit = await summary();
  assert.equal(readShare(afterEdit, "Lẩu"), undefined);
  assert.equal(readShare(afterEdit, "Bia"), 90000);
  assert.equal(afterEdit.members.find(({ id }: { id: string }) => id === binh.id).amountDue, 125000);
});

test("an image request leads to a split using the recognized receipt in the same draft", async (t) => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Lan", acceptedTerms: true,
  }), 201);
  const trip = await json(await call("/activities", "POST", accessToken, { title: "Bữa tối", personIds: [person.id] }), 201);
  const draftId = randomUUID();
  const itemId = randomUUID();
  const common = { sessionId: randomUUID(), kind: "message", entryIntent: "assistant", visibleActivityId: trip.id, timeZone: "Asia/Ho_Chi_Minh", history: [] };
  const toolResponse = (name: string, args: object) => Response.json({
    output: [{ type: "function_call", name, call_id: "image-flow", arguments: JSON.stringify(args) }],
  });
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    const { data } = JSON.parse(request.input[0].content);
    const sentence = request.input.at(-1).content;
    if (sentence === "Tôi muốn tải hóa đơn lên.") assert.equal(request.input[1].content.length, 4000);
    if (sentence === "Tôi muốn tải hóa đơn lên." || sentence === "Mở ảnh hóa đơn cũ để tải xuống giúp tôi.") {
      if (!request.tool_choice) return Response.json({
        output: [{ type: "message", content: [{ type: "output_text", text: sentence.includes("lên")
          ? "Hiện mình chưa thể tải ảnh hóa đơn lên." : "Bạn đang tìm ảnh đã lưu." }] }],
      });
      assert.equal(request.tool_choice.name, "classify_receipt_image_intent");
      return toolResponse("classify_receipt_image_intent", {
        wantsImage: sentence.includes("lên"), activityId: trip.id, afterUpload: null,
      });
    }
    if (!data.activeDraft) return toolResponse("request_receipt_image", { activityId: trip.id, afterUpload: "Mình trả, chia món bia cho mình" });
    if (data.activeDraft.pendingReceiptImage) {
      assert.equal(data.activeDraft.pendingReceiptImage.afterUpload, "Mình trả, chia món bia cho mình");
      return toolResponse("request_receipt_image", { activityId: trip.id, afterUpload: data.activeDraft.pendingReceiptImage.afterUpload });
    }
    assert.equal(data.activeDraft.receiptImage.merchantName, "Quán thử");
    assert.equal(data.activeDraft.items[0].id, itemId);
    assert.equal(data.activeDraft.items.find(({ name }: { name: string }) => name === "Giảm giá")?.amount, -20000);
    return toolResponse("patch_receipt_draft", {
      title: null, amount: null, payerId: person.id, participantIds: null, shares: null, items: null,
      itemAllocations: [{ itemId, participantIds: [person.id], shares: null }],
    });
  });
  const ask = (turn: object) => call("/ai/assistant/turn", "POST", accessToken, {
    ...common, turnId: randomUUID(), ...turn,
  }).then((response) => json(response, 200));
  const recovered = await ask({ text: "Tôi muốn tải hóa đơn lên.", history: [{ role: "assistant", text: "Thông tin hóa đơn. ".repeat(250) }] });
  assert.equal(recovered.receiptImageRequest.activityId, trip.id);
  assert.match(recovered.reply, /chọn ảnh/);
  assert.equal(recovered.action, undefined);
  const download = await ask({ text: "Mở ảnh hóa đơn cũ để tải xuống giúp tôi." });
  assert.equal(download.receiptImageRequest, undefined);
  assert.equal(download.reply, "Bạn đang tìm ảnh đã lưu.");

  const requested = await ask({ text: "Có cái phiếu của quán, đọc ảnh giúp mình. Mình trả, chia món bia cho mình." });
  assert.equal(requested.receiptImageRequest.activityId, trip.id);
  assert.match(requested.reply, /chọn ảnh/);
  assert.equal(requested.action, undefined);
  const reaffirmed = await ask({
    text: "Ừ, để mình gửi",
    activeDraft: { draftId, revision: 0, activityId: trip.id, title: "", amount: null, payerId: null, participantIds: [],
      pendingReceiptImage: { afterUpload: requested.receiptImageRequest.afterUpload }, items: [] },
  });
  assert.equal(reaffirmed.receiptImageRequest.draftId, draftId);
  assert.equal(reaffirmed.receiptImageRequest.afterUpload, "Mình trả, chia món bia cho mình");
  const prepared = await ask({
    text: "Mình trả, chia món bia cho mình",
    activeDraft: { draftId, revision: 2, activityId: trip.id, title: "Bữa tối", amount: 120000, payerId: null, participantIds: [],
      receiptImage: { title: "Bữa tối", amount: 120000, merchantName: "Quán thử", warnings: [] },
      items: [{ id: itemId, name: "Bia", amount: 140000, participantIds: [] },
        { id: randomUUID(), name: "Giảm giá", amount: -20000, participantIds: [] }] },
  });
  assert.equal(prepared.draftPatch.draftId, draftId);
  assert.equal(prepared.draftPatch.baseRevision, 2);
  assert.deepEqual(prepared.draftPatch.itemAllocations, [{ itemId, participantIds: [person.id] }]);
  assert.equal(prepared.receiptImageRequest, undefined);
});

test("an unqualified equal split fills in the draft group without asking again", async (t) => {
  const { accessToken, person } = await json(await call("/auth/register", "POST", undefined, {
    email: `${randomUUID()}@example.test`, password: randomUUID(), displayName: "Phúc", acceptedTerms: true,
  }), 201);
  const lan = await json(await call("/people", "POST", accessToken, { displayName: "Lan" }), 201);
  const binh = await json(await call("/people", "POST", accessToken, { displayName: "Bình" }), 201);
  const trip = await json(await call("/activities", "POST", accessToken, { title: "Bữa tối", personIds: [lan.id, binh.id] }), 201);
  const draft = { draftId: randomUUID(), revision: 3, activityId: trip.id, title: "Bữa tối", amount: 217000,
    payerId: lan.id, participantIds: [], items: [{ id: randomUUID(), name: "Lẩu", amount: 217000, participantIds: [] }] };
  const provider = t.mock.method(globalThis, "fetch", async () => Response.json({
    output: [{ type: "function_call", name: "split_receipt_draft_evenly", call_id: "split-all", arguments: '{"scope":"all"}' }],
  }));
  const ask = (text: string, activeDraft: typeof draft) => call("/ai/assistant/turn", "POST", accessToken, {
    sessionId: randomUUID(), turnId: randomUUID(), kind: "message", entryIntent: "assistant",
    visibleActivityId: trip.id, timeZone: "Asia/Ho_Chi_Minh", history: [], text, activeDraft,
  }).then((response) => json(response, 200));

  const initial = await ask("Chia đều hóa đơn ra đi.", draft);
  assert.deepEqual(initial.draftPatch, { draftId: draft.draftId, baseRevision: draft.revision, participantIds: initial.draftPatch.participantIds });
  assert.deepEqual(new Set(initial.draftPatch.participantIds), new Set([person.id, lan.id, binh.id]));
  const selected = { ...draft, items: [{ ...draft.items[0], participantIds: [lan.id, binh.id] }] };
  const repeated = await ask("Chia đều hóa đơn ra đi.", selected);
  assert.deepEqual(new Set(repeated.draftPatch.participantIds), new Set([lan.id, binh.id]));
  assert.equal(provider.mock.callCount(), 0);
  const everyone = await ask("Chia khoản này ra cho cả nhóm bằng nhau nhé.", selected);
  assert.deepEqual(new Set(everyone.draftPatch.participantIds), new Set([person.id, lan.id, binh.id]));
  const discounted = await ask("Chia đều hóa đơn ra đi.", {
    ...draft, items: [...draft.items, { id: randomUUID(), name: "Giảm giá", amount: -10000, participantIds: [] }],
  });
  assert.match(discounted.reply, /Chuyển sang chia tổng hóa đơn/);
  assert.equal(discounted.draftPatch, undefined);
});
