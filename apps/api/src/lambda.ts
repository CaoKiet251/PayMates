import { handle, type LambdaEvent, type LambdaContext } from "hono/aws-lambda";
import { z } from "zod";
import { databaseUrl, readSecret } from "./config/aws.js";

async function initialize() {
  if (process.env.DATABASE_SECRET_ARN) {
    const [url, integrations] = await Promise.all([
      databaseUrl(new URLSearchParams({
        sslmode: "verify-full",
        sslrootcert: "/var/task/rds-ca.pem",
        // End idle sessions even when Lambda freezes the pool's eviction timer.
        options: "-c idle_session_timeout=60000"
      })),
      readSecret(process.env.INTEGRATIONS_SECRET_ARN, z.record(z.string(), z.string()))
    ]);
    process.env.DATABASE_URL = url;
    for (const key of ["OPENAI_API_KEY", "OPENAI_LLM_MODEL", "OPENAI_TRANSCRIBE_MODEL", "OPENAI_MAX_AUDIO_BYTES", "OPENAI_REALTIME_ENABLED", "OPENAI_REALTIME_MODEL", "OPENAI_REALTIME_VOICE", "ZALO_BOT_TOKEN", "ZALO_WEBHOOK_SECRET"]) {
      if (integrations[key]) process.env[key] = integrations[key];
    }
  }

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
