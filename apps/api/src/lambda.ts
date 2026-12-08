import { handle, type LambdaEvent, type LambdaContext } from "hono/aws-lambda";
import { z } from "zod";
import { databaseUrl, readSecret } from "./config/aws.js";

async function initializeEnvironment() {
  if (process.env.DATABASE_SECRET_ARN) {
    const integrationsArn = process.env.INTEGRATIONS_SECRET_ARN;
    const [url, integrations] = await Promise.all([
      process.env.DATABASE_RESOURCE_ARN ? undefined : databaseUrl(new URLSearchParams({
        sslmode: "verify-full",
        sslrootcert: "/var/task/rds-ca.pem",
        // End idle sessions even when Lambda freezes the pool's eviction timer.
        options: "-c idle_session_timeout=60000"
      })),
      integrationsArn ? readSecret(integrationsArn, z.record(z.string(), z.string())) : undefined
    ]);
    if (url) process.env.DATABASE_URL = url;
    for (const key of ["OPENAI_API_KEY", "OPENAI_LLM_MODEL", "OPENAI_LLM_SERVICE_TIER", "OPENAI_TRANSCRIBE_MODEL", "OPENAI_MAX_AUDIO_BYTES", "OPENAI_REALTIME_ENABLED", "OPENAI_REALTIME_MODEL", "OPENAI_REALTIME_VOICE", "OPENAI_REALTIME_SPEED", "ZALO_BOT_TOKEN", "ZALO_WEBHOOK_SECRET"]) {
      if (integrations?.[key]) process.env[key] = integrations[key];
    }
  }

}

let environmentReady: ReturnType<typeof initializeEnvironment> | undefined;
function ensureEnvironment() {
  environmentReady ??= initializeEnvironment().catch((error: unknown) => {
    environmentReady = undefined;
    throw error;
  });
  return environmentReady;
}

async function initialize() {
  await ensureEnvironment();
  const { default: app } = await import("./app.js");
  return handle(app);
}

let ready: ReturnType<typeof initialize> | undefined;
export async function handler(event: LambdaEvent, context: LambdaContext) {
  ready ??= initialize().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return (await ready)(event, context);
}

export async function jobsHandler(event: { Records?: Array<{ body: string; messageId: string }> }) {
  const records = event.Records ?? [];
  if (!records.length) return { batchItemFailures: [] };
  await ensureEnvironment();
  const { receiptImageCleanupJob } = await import("./lib/jobs-queue.js");
  const reminderJob = z.union([z.tuple([z.uuid()]), z.tuple([z.uuid(), z.uuid()])]);
  const results = await Promise.allSettled(records.map(async ({ body }) => {
    if (body === receiptImageCleanupJob) {
      const { cleanReceiptImages } = await import("./routes/receipt-images.js");
      return cleanReceiptImages();
    }
    const { deliverPersonalReminder } = await import("./routes/zalo-personal-reminders.js");
    const [id, activityId] = reminderJob.parse(body.split(":"));
    return deliverPersonalReminder(id, activityId);
  }));
  return { batchItemFailures: results.flatMap((result, index) =>
    result.status === "rejected" ? [{ itemIdentifier: records[index]!.messageId }] : []) };
}
