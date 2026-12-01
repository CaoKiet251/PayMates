ALTER TABLE "auth_session" ADD COLUMN "access_token_hash" CHAR(64);
CREATE UNIQUE INDEX "auth_session_access_token_hash_key" ON "auth_session"("access_token_hash");

ALTER TABLE "person" ADD COLUMN "contact_owner_id" UUID;
CREATE INDEX "person_contact_owner_id_idx" ON "person"("contact_owner_id");
ALTER TABLE "person" ADD CONSTRAINT "person_contact_owner_id_fkey"
  FOREIGN KEY ("contact_owner_id") REFERENCES "person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Attribute existing contacts only when their links establish a single owner.
WITH contact_links AS (
  SELECT gm.person_id, sg.owner_person_id AS owner_id
  FROM group_member gm JOIN saved_group sg ON sg.id = gm.group_id
  UNION
  SELECT am.person_id, a.organizer_person_id AS owner_id
  FROM activity_member am JOIN activity a ON a.id = am.activity_id
), contact_owners AS (
  SELECT person_id, (array_agg(owner_id))[1] AS owner_id
  FROM contact_links
  WHERE person_id <> owner_id
  GROUP BY person_id
  HAVING count(*) = 1
)
UPDATE person p SET contact_owner_id = co.owner_id
FROM contact_owners co WHERE p.id = co.person_id AND p.account_key IS NULL;
