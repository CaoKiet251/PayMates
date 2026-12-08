import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { BeginTransactionCommand, CommitTransactionCommand, ExecuteStatementCommand, RDSDataClient } from "@aws-sdk/client-rds-data";
import { prismaDataApiAdapter } from "../src/lib/data-api.js";

test("Data API preserves UUID bindings and serializes queries before committing", async (t) => {
  const ids = ["fab63e26-caba-44c1-9ac4-c7b1674bdc6f", "6ab6a833-a465-4007-899d-8cdb7b18e46a"];
  let inFlight = false;
  let committed = false;
  t.mock.method(RDSDataClient.prototype, "send", async (command) => {
    if (command instanceof BeginTransactionCommand) return { transactionId: "transaction" };
    if (command instanceof CommitTransactionCommand) {
      assert.equal(inFlight, false);
      committed = true;
      return {};
    }
    assert.ok(command instanceof ExecuteStatementCommand);
    assert.equal(command.input.transactionId, "transaction");
    assert.equal(inFlight, false, "Data API rejects overlapping statements in one transaction");
    const [parameter] = command.input.parameters ?? [];
    assert.equal(parameter?.typeHint, "UUID");
    inFlight = true;
    await setTimeout(5);
    inFlight = false;
    return { records: [[parameter?.value]], columnMetadata: [{ name: "id", typeName: "uuid" }] };
  });
  const adapter = await prismaDataApiAdapter({ resourceArn: "test-db", secretArn: "test-secret", database: "test" }).connect();
  const tx = await adapter.startTransaction();
  const results = await Promise.all(ids.map((id) => tx.queryRaw({
    sql: "SELECT $1 AS id", args: [id], argTypes: [{ arity: "scalar", scalarType: "string", dbType: "UUID" }],
  })));
  assert.deepEqual(results.map(({ rows }) => rows), ids.map((id) => [[id]]));
  await tx.commit();
  assert.equal(committed, true);
  await adapter.dispose();
});
