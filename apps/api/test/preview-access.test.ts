import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const testDatabaseUrl = process.env.PAYMATES_TEST_DATABASE_URL;
assert.ok(testDatabaseUrl, "Set PAYMATES_TEST_DATABASE_URL to a disposable PostgreSQL database.");
process.env.DATABASE_URL = testDatabaseUrl;
process.env.API_WEB_ORIGIN = "https://preview.example.test";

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
