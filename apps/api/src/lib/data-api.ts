import { setTimeout } from "node:timers/promises";
import { RDSDataClient } from "@aws-sdk/client-rds-data";
import type { SqlDriverAdapterFactory, SqlQuery, SqlQueryable, Transaction } from "@prisma/driver-adapter-utils";
import { createPrismaPgAdapter } from "data-api-client/compat/prisma";

export function dataApiTarget() {
  const { DATABASE_RESOURCE_ARN: resourceArn, DATABASE_SECRET_ARN: secretArn, DATABASE_NAME: database } = process.env;
  if (!resourceArn) return undefined;
  if (!secretArn || !database) throw new Error("Incomplete RDS Data API configuration");
  return { resourceArn, secretArn, database };
}

export function dataApiClient() {
  const client = new RDSDataClient({
    maxAttempts: 1,
    useDualstackEndpoint: process.env.PAYMATES_AWS_DUALSTACK === "true",
  });
  client.middlewareStack.add((next) => async (args) => {
    const deadline = Date.now() + 22_000;
    for (;;) {
      try {
        return await next(args);
      } catch (error) {
        // Aurora rejects the statement before executing it while the writer resumes.
        if (!(error instanceof Error) || error.name !== "DatabaseResumingException" || Date.now() >= deadline) throw error;
        await setTimeout(1000);
      }
    }
  }, { step: "initialize", name: "waitForAuroraResume" });
  return client;
}

function bindNativeTypes(queryable: SqlQueryable) {
  const queryRaw = queryable.queryRaw.bind(queryable);
  const executeRaw = queryable.executeRaw.bind(queryable);
  const nativeTypes = (query: SqlQuery): SqlQuery => ({
    ...query,
    // Prisma exposes PostgreSQL UUIDs as strings with a native database type.
    argTypes: query.argTypes.map((type) => type.dbType === "UUID" ? { ...type, scalarType: "uuid" } : type),
  });
  queryable.queryRaw = (query) => queryRaw(nativeTypes(query));
  queryable.executeRaw = (query) => executeRaw(nativeTypes(query));
}

function serializeTransaction(transaction: Transaction) {
  let pending = Promise.resolve();
  function enqueue<T>(execute: () => Promise<T>) {
    const result = pending.then(execute);
    pending = result.then(() => undefined);
    void pending.catch(() => undefined);
    return result;
  }
  const queryRaw = transaction.queryRaw.bind(transaction);
  const executeRaw = transaction.executeRaw.bind(transaction);
  const commit = transaction.commit.bind(transaction);
  const rollback = transaction.rollback.bind(transaction);
  // Prisma may load multiple relations concurrently. Data API allows one query per transaction at a time.
  transaction.queryRaw = (query) => enqueue(() => queryRaw(query));
  transaction.executeRaw = (query) => enqueue(() => executeRaw(query));
  transaction.commit = () => pending.then(commit);
  transaction.rollback = () => pending.then(rollback, rollback);
}

export function prismaDataApiAdapter(target: NonNullable<ReturnType<typeof dataApiTarget>>): SqlDriverAdapterFactory {
  // The upstream type declares column type codes as number[] rather than Prisma's numeric union.
  const factory = createPrismaPgAdapter({
    ...target, client: dataApiClient(), retryOptions: { enabled: false },
  }) as unknown as SqlDriverAdapterFactory;
  return {
    provider: factory.provider,
    adapterName: factory.adapterName,
    async connect() {
      const adapter = await factory.connect();
      bindNativeTypes(adapter);
      const start = adapter.startTransaction.bind(adapter);
      adapter.startTransaction = async (isolationLevel) => {
        const transaction = await start(isolationLevel);
        bindNativeTypes(transaction);
        serializeTransaction(transaction);
        // Data API transactions use separate commit and rollback API calls.
        transaction.options.usePhantomQuery = true;
        return transaction;
      };
      return adapter;
    },
  };
}
