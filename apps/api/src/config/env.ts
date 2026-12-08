import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Node does not load .env files by itself. Load the package file first and
// then fall back to the monorepo root for the documented local setup.
dotenv.config({ path: resolve(packageRoot, ".env") });
dotenv.config({ path: resolve(packageRoot, "../../.env") });

const EnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_RESOURCE_ARN: z.string().min(1).optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().optional(),
  API_WEB_ORIGIN: z.url().optional(),
  OPENAI_API_KEY: z.string().trim().transform((value) => value || undefined).optional(),
  OPENAI_LLM_MODEL: z.string().default("gpt-6-luna"),
  OPENAI_LLM_SERVICE_TIER: z.enum(["auto", "default", "fast"]).optional(),
  OPENAI_REALTIME_ENABLED: z.preprocess((value) => value === "true" || value === true, z.boolean()),
  OPENAI_REALTIME_MODEL: z.string().default("gpt-realtime-2.1-mini"),
  OPENAI_REALTIME_VOICE: z.string().default("cedar"),
  OPENAI_REALTIME_SPEED: z.coerce.number().min(0.25).max(1.5).default(1),
  OPENAI_TRANSCRIBE_MODEL: z.string().default("gpt-transcribe"),
  OPENAI_MAX_AUDIO_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024)
}).refine((config) => config.DATABASE_RESOURCE_ARN || config.DATABASE_URL, {
  path: ["DATABASE_URL"], message: "Set DATABASE_URL or configure RDS Data API",
});

export const env = EnvironmentSchema.parse(process.env);
