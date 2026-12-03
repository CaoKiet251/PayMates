ALTER TABLE "person"
    ADD COLUMN "zalo_link_code_hash" CHAR(64),
    ADD COLUMN "zalo_link_expires_at" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "person_zalo_link_code_hash_key" ON "person"("zalo_link_code_hash");
