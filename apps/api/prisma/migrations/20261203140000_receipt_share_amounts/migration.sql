ALTER TABLE "receipt_participant"
  ADD COLUMN "share_amount" INTEGER,
  ADD CONSTRAINT "receipt_participant_share_amount_nonnegative" CHECK ("share_amount" >= 0);

ALTER TABLE "receipt_item_participant"
  ADD COLUMN "share_amount" INTEGER,
  ADD CONSTRAINT "receipt_item_participant_share_amount_nonnegative" CHECK ("share_amount" >= 0);
