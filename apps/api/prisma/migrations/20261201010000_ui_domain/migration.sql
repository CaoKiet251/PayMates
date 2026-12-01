ALTER TABLE "person"
  ADD COLUMN "password_hash" VARCHAR(255),
  ADD COLUMN "phone" VARCHAR(32),
  ADD COLUMN "bank_name" VARCHAR(80),
  ADD COLUMN "bank_account" VARCHAR(64),
  ADD COLUMN "bank_holder" VARCHAR(160);

ALTER TABLE "saved_group"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "emoji" VARCHAR(16);

ALTER TABLE "activity"
  ADD COLUMN "bank_name" VARCHAR(80),
  ADD COLUMN "bank_account" VARCHAR(64),
  ADD COLUMN "bank_holder" VARCHAR(160);

CREATE TABLE "payment_method" (
  "id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "bank_name" VARCHAR(80) NOT NULL,
  "account_number" VARCHAR(64) NOT NULL,
  "account_holder" VARCHAR(160) NOT NULL,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_method_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "receipt" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "payer_id" UUID NOT NULL,
  "code" VARCHAR(32) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "merchant_name" VARCHAR(160),
  "amount" INTEGER NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'APPROVED',
  "image_url" TEXT,
  "note" TEXT,
  "purchased_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "receipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "receipt_participant" (
  "receipt_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  CONSTRAINT "receipt_participant_pkey" PRIMARY KEY ("receipt_id", "person_id")
);

CREATE TABLE "receipt_item" (
  "id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "amount" INTEGER NOT NULL,
  CONSTRAINT "receipt_item_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "receipt_item_participant" (
  "item_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  CONSTRAINT "receipt_item_participant_pkey" PRIMARY KEY ("item_id", "person_id")
);

CREATE TABLE "settlement" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "debtor_id" UUID NOT NULL,
  "creditor_id" UUID NOT NULL,
  "amount" INTEGER NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  "paid_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "settlement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity_event" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "type" VARCHAR(40) NOT NULL,
  "payload" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "activity_event_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "receipt_activity_id_code_key" ON "receipt"("activity_id", "code");
CREATE INDEX "payment_method_person_id_idx" ON "payment_method"("person_id");
CREATE INDEX "receipt_activity_id_idx" ON "receipt"("activity_id");
CREATE INDEX "receipt_item_receipt_id_idx" ON "receipt_item"("receipt_id");
CREATE INDEX "settlement_activity_id_idx" ON "settlement"("activity_id");
CREATE INDEX "activity_event_activity_id_created_at_idx" ON "activity_event"("activity_id", "created_at");

ALTER TABLE "payment_method" ADD CONSTRAINT "payment_method_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "receipt_participant" ADD CONSTRAINT "receipt_participant_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_participant" ADD CONSTRAINT "receipt_participant_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_item" ADD CONSTRAINT "receipt_item_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_item_participant" ADD CONSTRAINT "receipt_item_participant_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "receipt_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_item_participant" ADD CONSTRAINT "receipt_item_participant_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "settlement" ADD CONSTRAINT "settlement_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "settlement" ADD CONSTRAINT "settlement_debtor_id_fkey" FOREIGN KEY ("debtor_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "settlement" ADD CONSTRAINT "settlement_creditor_id_fkey" FOREIGN KEY ("creditor_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "activity_event" ADD CONSTRAINT "activity_event_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "activity_event" ADD CONSTRAINT "activity_event_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
