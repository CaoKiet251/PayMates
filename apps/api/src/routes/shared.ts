import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFixedShares } from "../lib/receipt-shares.js";
import type { Prisma } from "../generated/client.js";
import { prisma as prismaClient } from "../lib/prisma.js";

// Prisma is regenerated during the API build after migrations. The loose
// runtime type keeps each small route module readable before generation.
export const prisma: any = prismaClient;

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
}

export function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

export function asInt(value: unknown, fallback = 0) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, encoded: string | null) {
  if (!encoded) return false;
  const [salt, expected] = encoded.split(":");
  if (!salt || !expected) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, "hex"));
}

export function hashToken(token: string) { return createHash("sha256").update(token).digest("hex"); }
export const ACCESS_TOKEN_LIFETIME = 900;

export function personView(person: any) {
  return { id: person.id, name: person.displayName, displayName: person.displayName, email: person.accountKey, phone: person.phone, bank: person.bankName, accountNumber: person.bankAccount, accountHolder: person.bankHolder, zaloChatId: person.zaloChatId ?? null };
}

export function personNameView(person: { id: string; displayName: string }) {
  return { id: person.id, name: person.displayName, displayName: person.displayName };
}

export function contactView(person: any, actorId: string) {
  return person.id === actorId || person.contactOwnerId === actorId ? personView(person) : personNameView(person);
}

export function memberView(member: any) {
  const person = member.person;
  return { id: person.id, personId: person.id, name: person.displayName, initials: person.displayName.split(/\s+/).map((part: string) => part[0]).join("").slice(-2).toUpperCase(), phone: person.phone, role: member.role.toLowerCase(), status: member.status.toLowerCase() };
}

export function receiptView(receipt: any, canReadPrivate = true) {
  return {
    id: receipt.id, code: receipt.code, title: receipt.title, merchantName: receipt.merchantName, amount: receipt.amount,
    status: receipt.status.toLowerCase(), imageUrl: receipt.imageUrl,
    hasImage: Boolean(receipt.evidence && (canReadPrivate || receipt.evidence.shared)),
    purchasedAt: receipt.purchasedAt?.toISOString(), updatedAt: receipt.updatedAt?.toISOString(), note: receipt.note,
    payerId: receipt.payerId, payerName: receipt.payer.displayName,
    participantIds: receipt.participants.map(({ personId }: { personId: string }) => personId),
    shares: readFixedShares(receipt.participants),
    items: receipt.items.map((item: any) => ({
      id: item.id, name: item.name, amount: item.amount,
      participantIds: item.participants.map(({ personId }: { personId: string }) => personId),
      shares: readFixedShares(item.participants),
    })),
  };
}

export async function getActor(request: Request) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const now = new Date();
  const cutoff = new Date(now.getTime() - ACCESS_TOKEN_LIFETIME * 1000);
  const session = await prismaClient.authSession.findUnique({
    where: {
      accessTokenHash: hashToken(token),
      expiresAt: { gt: now },
      OR: [{ lastRefreshedAt: { gt: cutoff } }, { lastRefreshedAt: null, issuedAt: { gt: cutoff } }],
      revokedAt: null
    },
    include: { person: true }
  });
  return session?.person ?? null;
}

export async function createSession(personId: string, rememberMe = false, db: Prisma.TransactionClient = prismaClient) {
  const accessToken = randomBytes(32).toString("base64url");
  const refreshToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000);
  const session = await db.authSession.create({ data: { personId, accessTokenHash: hashToken(accessToken), refreshTokenHash: hashToken(refreshToken), rememberMe, expiresAt } });
  return { accessToken, refreshToken, sessionId: session.id, expiresInSeconds: ACCESS_TOKEN_LIFETIME, sessionExpiresAt: expiresAt.toISOString() };
}

export function activityAccess(personId: string): Prisma.ActivityWhereInput {
  return { OR: [{ organizerPersonId: personId }, { members: { some: { personId, status: "ACTIVE", removedAt: null } } }] };
}

export function isActivityClosed(status: string) {
  return status === "SETTLEMENT" || status === "COMPLETED";
}

export async function lockActivity(db: Prisma.TransactionClient, id: string) {
  const [activity] = await db.$queryRaw<Array<{ status: string; organizerPersonId: string }>>`
    SELECT status, organizer_person_id AS "organizerPersonId" FROM activity WHERE id = ${id}::uuid FOR NO KEY UPDATE
  `;
  return activity;
}

export function workspacePeople(personId: string): Prisma.PersonWhereInput {
  return { OR: [
    { id: personId },
    { contactOwnerId: personId },
    { accountKey: null, contactOwnerId: null, OR: [
      { groupMemberships: { some: { group: { ownerPersonId: personId } } } },
      { activityMemberships: { some: { activity: { organizerPersonId: personId } } } }
    ] }
  ] };
}

export function refreshTokenFromRequest(request: Request, input: Record<string, unknown>) {
  const cookie = request.headers.get("cookie")?.match(/paymates_refresh=([^;]+)/)?.[1];
  return asString(input.refreshToken, cookie ?? "");
}

export const unauthorized = (c: any) => c.json({ code: "UNAUTHORIZED", message: "Cần đăng nhập." }, 401);
export const notFound = (c: any) => c.json({ code: "NOT_FOUND", message: "Không tìm thấy dữ liệu." }, 404);
