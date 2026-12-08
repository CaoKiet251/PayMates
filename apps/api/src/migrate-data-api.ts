import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { BeginTransactionCommand, CommitTransactionCommand, ExecuteStatementCommand, RollbackTransactionCommand } from "@aws-sdk/client-rds-data";
import { parse } from "libpg-query";
import { dataApiClient, dataApiTarget } from "./lib/data-api.js";

export async function migrateWithDataApi(target: NonNullable<ReturnType<typeof dataApiTarget>>) {
  const directory = new URL("../prisma/migrations/", import.meta.url);
  const migrations = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  const client = dataApiClient();
  const { transactionId } = await client.send(new BeginTransactionCommand(target));
  if (!transactionId) throw new Error("Data API did not start the migration transaction");
  const execute = (sql: string, parameters?: Record<string, string>) => client.send(new ExecuteStatementCommand({
    ...target, transactionId, sql,
    parameters: Object.entries(parameters ?? {}).map(([name, stringValue]) => ({ name, value: { stringValue } })),
  }));

  try {
    await execute("SET LOCAL statement_timeout = '40s'");
    // Use the same advisory lock key as Prisma Migrate while both transports are available.
    await execute("SELECT 1 FROM pg_advisory_xact_lock(72707369)");
    await execute(`CREATE TABLE IF NOT EXISTS public._prisma_migrations (
      id VARCHAR(36) PRIMARY KEY, checksum VARCHAR(64) NOT NULL, finished_at TIMESTAMPTZ,
      migration_name VARCHAR(255) NOT NULL, logs TEXT, rolled_back_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(), applied_steps_count INTEGER NOT NULL DEFAULT 0
    )`);
    const { records = [] } = await execute(`SELECT migration_name, checksum, finished_at IS NOT NULL
      FROM public._prisma_migrations WHERE rolled_back_at IS NULL`);
    const applied = new Map<string, string>();
    for (const [name, checksum, finished] of records) {
      if (!name?.stringValue || !checksum?.stringValue || !finished?.booleanValue) {
        throw new Error("Resolve the unfinished Prisma migration before deploying through Data API");
      }
      applied.set(name.stringValue, checksum.stringValue);
    }

    for (const name of migrations) {
      const content = await readFile(new URL(`${name}/migration.sql`, directory));
      const checksum = createHash("sha256").update(content).digest("hex");
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) throw new Error(`Applied migration has changed: ${name}`);
        continue;
      }
      const { stmts } = await parse(content.toString("utf8"));
      for (const statement of stmts) {
        if (statement.stmt.TransactionStmt) throw new Error(`Migration contains transaction control: ${name}`);
        const start = statement.stmt_location ?? 0;
        const end = statement.stmt_len ? start + statement.stmt_len : content.length;
        await execute(content.subarray(start, end).toString("utf8").trim());
      }
      await execute(`INSERT INTO public._prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count)
        VALUES (:id, :checksum, :name, now(), 1)`, { id: randomUUID(), checksum, name });
      console.info("Applied Data API migration", name);
    }
    await client.send(new CommitTransactionCommand({ ...target, transactionId }));
  } catch (error) {
    await client.send(new RollbackTransactionCommand({ ...target, transactionId })).catch(() => undefined);
    throw error;
  } finally {
    client.destroy();
  }
}
