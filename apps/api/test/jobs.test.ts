import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { SendMessageBatchCommand, SQSClient } from "@aws-sdk/client-sqs";

const url = process.env.PAYMATES_TEST_DATABASE_URL;
assert.ok(url, "Set PAYMATES_TEST_DATABASE_URL to a disposable PostgreSQL database.");
const databaseUrl = new URL(url);
databaseUrl.searchParams.set("application_name", "paymates_jobs_test");
process.env.DATABASE_URL = databaseUrl.href;
process.env.DATABASE_POOL_MAX = "6";
process.env.PAYMATES_PERSONAL_REMINDER_QUEUE = "http://localhost/unused-test-queue";
process.env.ZALO_BOT_TOKEN = "test-bot-token";
process.env.INTEGRATION_FUNCTION_NAME = "";

const { default: app } = await import("../src/app.js");
const { jobsHandler } = await import("../src/lambda.js");
const { prisma } = await import("../src/lib/prisma.js");
after(() => prisma.$disconnect());

test("SQS partial failure rolls back a reminder batch and retry safely delivers each accepted reminder", async (t) => {
  const post = (path: string, body: object, token?: string) => app.request(`/api/v1${path}`, {
    method: "POST", body: JSON.stringify(body), headers: {
      "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const registration = await post("/auth/register", {
    email: `${randomUUID()}@example.test`, displayName: "Organizer", password: "test-password", acceptedTerms: true,
  });
  assert.equal(registration.status, 201);
  const { accessToken } = await registration.json();
  const personIds = [];
  for (const displayName of ["Bình", "Lan"]) {
    const contact = await post("/people", { displayName }, accessToken);
    assert.equal(contact.status, 201);
    const { id } = await contact.json();
    await prisma.person.update({ where: { id }, data: { zaloChatId: `queue-${id}` } });
    personIds.push(id);
  }
  const creation = await post("/activities", {
    title: "Reminder retry", personIds, receipts: [{ title: "Bữa ăn", amount: 90000 }],
  }, accessToken);
  assert.equal(creation.status, 201);
  const { id: activityId } = await creation.json();
  assert.equal((await post(`/activities/${activityId}/finish`, {}, accessToken)).status, 200);
  const path = `/zalo/activities/${activityId}/personal-reminders`;
  const preview = await post(`${path}/preview`, {}, accessToken);
  assert.equal(preview.status, 200);
  const { previewHash } = await preview.json();
  const requestId = randomUUID();
  const checkStatus = () => app.request(`/api/v1${path}/${requestId}`, { headers: { Authorization: `Bearer ${accessToken}` } });

  const sends = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, result: { message_id: "sent" } }));
  let failPartOfBatch = true;
  let accepted: Array<{ body: string; messageId: string }> = [];
  const running: Array<ReturnType<typeof jobsHandler>> = [];
  t.mock.method(SQSClient.prototype, "send", async (command: SendMessageBatchCommand) => {
    assert.ok(command instanceof SendMessageBatchCommand);
    const entries = command.input.Entries ?? [];
    assert.equal(entries.length, 2);
    accepted = (failPartOfBatch ? entries.slice(0, 1) : entries).map(({ Id, MessageBody }) => ({ messageId: Id!, body: MessageBody! }));
    if (failPartOfBatch) {
      return { Failed: [{ Id: entries[1]!.Id, Code: "InternalError", SenderFault: false }] };
    }
    running.push(jobsHandler({ Records: accepted }));
    for (let attempt = 0; attempt < 100; attempt++) {
      const [row] = await prisma.$queryRaw<Array<{ waiting: boolean }>>`
        SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name = 'paymates_jobs_test'
          AND wait_event_type = 'Lock') AS waiting
      `;
      if (row?.waiting) return { Successful: entries };
      await setTimeout(10);
    }
    assert.fail("The worker should wait for the submitting transaction to finish");
  });

  assert.equal((await post(path, { requestId, previewHash }, accessToken)).status, 503);
  assert.equal((await checkStatus()).status, 404);
  assert.deepEqual(await jobsHandler({ Records: accepted }), { batchItemFailures: [] });
  assert.equal(sends.mock.callCount(), 0);

  failPartOfBatch = false;
  assert.equal((await post(path, { requestId, previewHash }, accessToken)).status, 202);
  assert.deepEqual(await Promise.all(running), [{ batchItemFailures: [] }]);
  const status = await checkStatus();
  assert.equal(status.status, 200);
  assert.deepEqual((await status.json()).deliveries.map(({ status }: { status: string }) => status), ["sent", "sent"]);
  const legacyRecords = accepted.map(({ body, messageId }) => ({ body: body.split(":")[0]!, messageId }));
  assert.deepEqual(await jobsHandler({ Records: legacyRecords }), { batchItemFailures: [] });
  assert.equal(sends.mock.callCount(), 2);
});
