import { hashPassword, prisma } from "./routes/shared.js";

const ids = {
  organizer: "00000000-0000-4000-8000-000000000001",
  an: "00000000-0000-4000-8000-000000000002",
  binh: "00000000-0000-4000-8000-000000000003",
  tuan: "00000000-0000-4000-8000-000000000004",
  linh: "00000000-0000-4000-8000-000000000005",
  group: "10000000-0000-4000-8000-000000000001",
  activity: "20000000-0000-4000-8000-000000000001",
  weekendActivity: "20000000-0000-4000-8000-000000000002",
  receiptDinner: "30000000-0000-4000-8000-000000000001",
  receiptStay: "30000000-0000-4000-8000-000000000002",
  receiptCafe: "30000000-0000-4000-8000-000000000003",
  itemDinner: "40000000-0000-4000-8000-000000000001",
  itemStay: "40000000-0000-4000-8000-000000000002",
  settlement: "50000000-0000-4000-8000-000000000001",
  event: "60000000-0000-4000-8000-000000000001"
};

const people = [
  [ids.organizer, "Minh Trí", "minhtri.organizer@paymates.vn", "0903123456", "Techcombank", "19036888209888", "NGUYEN MINH TRI"],
  [ids.an, "An Nguyễn", null, "0909123456", "Vietcombank", "0123456789", "NGUYEN AN"],
  [ids.binh, "Lê Bình", null, "0918123456", "MB Bank", "0987654321", "LE BINH"],
  [ids.tuan, "Tuấn Kiệt", null, "0987123456", "ACB", "1122334455", "TUAN KIET"],
  [ids.linh, "Linh Phạm", null, "0938123456", "BIDV", "5566778899", "PHAM LINH"]
] as const;

async function execute(sql: string, ...params: unknown[]) {
  await prisma.$executeRawUnsafe(sql, ...params);
}

async function seedPeople() {
  const passwordHash = hashPassword("EmeraldPass2025!");
  for (const [id, name, email, phone, bank, account, holder] of people) {
    await execute(
      `INSERT INTO person (id, display_name, account_key, password_hash, phone, bank_name, bank_account, bank_holder, updated_at)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
       ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, account_key = EXCLUDED.account_key,
       phone = EXCLUDED.phone, bank_name = EXCLUDED.bank_name, bank_account = EXCLUDED.bank_account,
       bank_holder = EXCLUDED.bank_holder, updated_at = CURRENT_TIMESTAMP`,
      id, name, email, id === ids.organizer ? passwordHash : null, phone, bank, account, holder
    );
  }
  await execute(`INSERT INTO terms_acceptance (id, person_id, terms_version) VALUES ($1::uuid, $2::uuid, '2026-11-demo') ON CONFLICT DO NOTHING`, "70000000-0000-4000-8000-000000000001", ids.organizer);
}

async function seedGroups() {
  await execute(`INSERT INTO saved_group (id, owner_person_id, name, description, emoji) VALUES ($1::uuid, $2::uuid, $3, $4, $5) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, emoji = EXCLUDED.emoji`, ids.group, ids.organizer, "Team Đà Lạt", "Nhóm du lịch cuối tuần và các chuyến đi chung", "🏕️");
  for (const [personId, role] of [[ids.organizer, "OWNER"], [ids.an, "MEMBER"], [ids.binh, "MEMBER"], [ids.tuan, "MEMBER"], [ids.linh, "MEMBER"]] as const) {
    await execute(`INSERT INTO group_member (group_id, person_id, role) VALUES ($1::uuid, $2::uuid, $3) ON CONFLICT (group_id, person_id) DO UPDATE SET role = EXCLUDED.role`, ids.group, personId, role);
  }
}

async function seedActivities() {
  await execute(`INSERT INTO activity (id, saved_group_id, organizer_person_id, title, description, starts_at, default_due_at, status, bank_name, bank_account, bank_holder, updated_at) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, '2026-11-21T08:00:00Z', '2026-12-05T23:59:59Z', 'SETTLEMENT', 'Techcombank', '19036888209888', 'NGUYEN MINH TRI', CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, status = EXCLUDED.status, updated_at = CURRENT_TIMESTAMP`, ids.activity, ids.group, ids.organizer, "Chuyến đi Đà Lạt 3N2Đ", "Theo dõi chi phí chuyến đi Đà Lạt cùng Team Đà Lạt");
  await execute(`INSERT INTO activity (id, organizer_person_id, title, description, starts_at, status, bank_name, bank_account, bank_holder, updated_at) VALUES ($1::uuid, $2::uuid, $3, $4, '2026-12-12T09:00:00Z', 'ACTIVE', 'Techcombank', '19036888209888', 'NGUYEN MINH TRI', CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, updated_at = CURRENT_TIMESTAMP`, ids.weekendActivity, ids.organizer, "Tiệc tất niên nhóm", "Hoạt động mẫu mới tạo để test dashboard");
  for (const activityId of [ids.activity, ids.weekendActivity]) {
    for (const [personId, role] of [[ids.organizer, "ORGANIZER"], [ids.an, "MEMBER"], [ids.binh, "MEMBER"], [ids.tuan, "MEMBER"], [ids.linh, "MEMBER"]] as const) {
      await execute(`INSERT INTO activity_member (id, activity_id, person_id, role, status) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, 'ACTIVE') ON CONFLICT (activity_id, person_id) DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE'`, activityId, personId, role);
    }
  }
}

async function seedPaymentMethods() {
  await execute(`INSERT INTO payment_method (id, person_id, bank_name, account_number, account_holder, is_default) VALUES ($1::uuid, $2::uuid, 'Techcombank', '19036888209888', 'NGUYEN MINH TRI', true) ON CONFLICT (id) DO NOTHING`, "80000000-0000-4000-8000-000000000001", ids.organizer);
  await execute(`INSERT INTO payment_method (id, person_id, bank_name, account_number, account_holder, is_default) VALUES ($1::uuid, $2::uuid, 'Vietcombank', '0123456789', 'NGUYEN AN', true) ON CONFLICT (id) DO NOTHING`, "80000000-0000-4000-8000-000000000002", ids.an);
}

async function seedReceipts() {
  const receipts = [
    [ids.receiptDinner, "HD-001", "Lẩu Tao Ngộ", "Lẩu Tao Ngộ", 2240000, ids.organizer, "APPROVED"],
    [ids.receiptStay, "HD-002", "Homestay Đà Lạt", "Dalat Memory Homestay", 3600000, ids.an, "APPROVED"],
    [ids.receiptCafe, "HD-003", "Cà phê Lululola", "Lululola Coffee", 680000, ids.binh, "CLARIFICATION"]
  ] as const;
  for (const [id, code, title, merchant, amount, payerId, status] of receipts) {
    await execute(`INSERT INTO receipt (id, activity_id, payer_id, code, title, merchant_name, amount, status, purchased_at, updated_at) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, status = EXCLUDED.status, updated_at = CURRENT_TIMESTAMP`, id, ids.activity, payerId, code, title, merchant, amount, status);
  }
  for (const personId of [ids.organizer, ids.an, ids.binh, ids.tuan, ids.linh]) await execute(`INSERT INTO receipt_participant (receipt_id, person_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, ids.receiptDinner, personId);
  for (const personId of [ids.organizer, ids.an, ids.binh, ids.tuan, ids.linh]) await execute(`INSERT INTO receipt_participant (receipt_id, person_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, ids.receiptStay, personId);
  for (const personId of [ids.organizer, ids.an, ids.binh]) await execute(`INSERT INTO receipt_participant (receipt_id, person_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, ids.receiptCafe, personId);
  await execute(`INSERT INTO receipt_item (id, receipt_id, name, amount) VALUES ($1::uuid, $2::uuid, 'Combo lẩu nhóm', 1800000) ON CONFLICT (id) DO NOTHING`, ids.itemDinner, ids.receiptDinner);
  await execute(`INSERT INTO receipt_item (id, receipt_id, name, amount) VALUES ($1::uuid, $2::uuid, 'Phòng family 2 đêm', 3600000) ON CONFLICT (id) DO NOTHING`, ids.itemStay, ids.receiptStay);
  for (const personId of [ids.organizer, ids.an, ids.binh, ids.tuan, ids.linh]) await execute(`INSERT INTO receipt_item_participant (item_id, person_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, ids.itemDinner, personId);
  for (const personId of [ids.organizer, ids.an, ids.binh, ids.tuan, ids.linh]) await execute(`INSERT INTO receipt_item_participant (item_id, person_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, ids.itemStay, personId);
}

async function seedSettlement() {
  await execute(`INSERT INTO settlement (id, activity_id, debtor_id, creditor_id, amount, status) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 960000, 'PENDING') ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, status = EXCLUDED.status`, ids.settlement, ids.activity, ids.an, ids.organizer);
  await execute(`INSERT INTO activity_event (id, activity_id, actor_id, type, payload) VALUES ($1::uuid, $2::uuid, $3::uuid, 'SEED_CREATED', '{"source":"demo-seed","version":1}'::jsonb) ON CONFLICT (id) DO NOTHING`, ids.event, ids.activity, ids.organizer);
}

async function main() {
  await seedPeople();
  await seedGroups();
  await seedActivities();
  await seedPaymentMethods();
  await seedReceipts();
  await seedSettlement();
  console.log("PayMates demo data seeded.");
  console.log("Login: minhtri.organizer@paymates.vn / EmeraldPass2025!");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
