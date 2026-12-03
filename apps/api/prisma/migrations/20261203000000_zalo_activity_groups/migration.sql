ALTER TABLE "activity"
    ADD COLUMN "zalo_group_chat_id" VARCHAR(128),
    ADD COLUMN "zalo_group_link_id" UUID,
    ADD COLUMN "zalo_group_code_hash" CHAR(64),
    ADD COLUMN "zalo_group_code_expires_at" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "activity_zalo_group_code_hash_key" ON "activity"("zalo_group_code_hash");
