CREATE TABLE "receipt_image" (
    "id" UUID PRIMARY KEY,
    "activity_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "checksum" CHAR(64) NOT NULL,
    "mime" VARCHAR(32) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "receipt_id" UUID UNIQUE,
    CONSTRAINT "receipt_image_receipt_id_fkey" FOREIGN KEY ("receipt_id")
      REFERENCES "receipt"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "receipt_image_expires_at_idx" ON "receipt_image"("expires_at");
CREATE EXTENSION IF NOT EXISTS unaccent;
