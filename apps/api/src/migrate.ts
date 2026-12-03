import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { databaseUrl } from "./config/aws.js";

export async function handler(event: { RequestType: "Create" | "Update" | "Delete" }) {
  if (event.RequestType !== "Delete") {
    const url = await databaseUrl(new URLSearchParams({
      schema: "public",
      connect_timeout: "60",
      sslmode: "require",
      sslaccept: "strict",
      sslcert: "/var/task/rds-ca.pem"
    }));

    try {
      const { stdout } = await promisify(execFile)(process.execPath, [
        "node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "apps/api/prisma7.config.ts"
      ], { env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1" }, timeout: 240_000 });
      console.log(stdout.trim());
    } catch (error) {
      const { stderr } = error as { stderr?: string };
      console.error(stderr?.replaceAll(url, "[database URL]"));
      throw new Error("Prisma migrate deploy failed. See the migration Lambda logs.");
    }
  }

  return { PhysicalResourceId: "paymates-prisma-migrations" };
}
