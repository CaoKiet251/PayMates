import "dotenv/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

const configDir = dirname(fileURLToPath(import.meta.url));

// Support both `apps/api/.env` and the monorepo root `.env` during local work.
dotenv.config({ path: resolve(configDir, "../../.env") });
dotenv.config({ path: resolve(configDir, ".env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations"
  },
  datasource: {
    // The fallback is only for `prisma generate`; runtime API connections must
    // provide DATABASE_URL through the environment.
    url:
      process.env.DATABASE_URL ??
      "postgresql://paymates:paymates@localhost:5432/paymates?schema=public"
  }
});
