ALTER TABLE "person" ADD COLUMN "zalo_chat_id" VARCHAR(128);
CREATE UNIQUE INDEX "person_zalo_chat_id_key" ON "person"("zalo_chat_id");
