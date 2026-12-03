CREATE TABLE "ai_mutation" (
  "actor_id" UUID NOT NULL,
  "operation" VARCHAR(100) NOT NULL,
  "request_id" UUID NOT NULL,
  "payload_hash" CHAR(64) NOT NULL,
  "result" JSONB,
  CONSTRAINT "ai_mutation_pkey" PRIMARY KEY ("actor_id", "operation", "request_id")
);
