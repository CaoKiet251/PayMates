import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { prisma as prismaClient } from "../lib/prisma.js";

// Prisma is regenerated during the API build after migrations. The loose
// runtime type keeps each small route module readable before generation.
export const prisma: any = prismaClient;

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try { return (await request.json()) as Record<string, unknown>; } catch { return {}; }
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
export function createAccessToken(personId: string) { return `${personId}.${randomBytes(24).toString("base64url")}`; }

export function personView(person: any) {
  return { id: person.id, name: person.displayName, displayName: person.displayName, email: person.accountKey, phone: person.phone, bank: person.bankName, accountNumber: person.bankAccount, accountHolder: person.bankHolder, zaloChatId: person.zaloChatId ?? null };
}

export function memberView(member: any) {
  const person = member.person;
  return { id: person.id, personId: person.id, name: person.displayName, initials: person.displayName.split(/\s+/).map((part: string) => part[0]).join("").slice(-2).toUpperCase(), phone: person.phone, role: member.role.toLowerCase(), status: member.status.toLowerCase() };
}

export function receiptView(receipt: any) {
  return { id: receipt.id, code: receipt.code, title: receipt.title, merchantName: receipt.merchantName, amount: receipt.amount, status: receipt.status.toLowerCase(), imageUrl: receipt.imageUrl, note: receipt.note, payerId: receipt.payerId, payerName: receipt.payer.displayName, participantIds: receipt.participants.map((item: any) => item.personId), items: receipt.items.map((item: any) => ({ id: item.id, name: item.name, amount: item.amount, participantIds: item.participants.map((participant: any) => participant.personId) })) };
}

export function actorIdFromRequest(request: Request) {
  const explicit = request.headers.get("x-person-id");
  if (explicit) return explicit;
  const authorization = request.headers.get("authorization");
  return authorization?.startsWith("Bearer ") ? authorization.slice(7).split(".")[0] : null;
}

export async function getActor(request: Request) {
  const id = actorIdFromRequest(request);
  return id ? prisma.person.findUnique({ where: { id } }) : prisma.person.findFirst({ orderBy: { createdAt: "asc" } });
}

export async function createSession(personId: string, rememberMe = false) {
  const refreshToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000);
  const session = await prisma.authSession.create({ data: { personId, refreshTokenHash: hashToken(refreshToken), rememberMe, expiresAt } });
  return { accessToken: createAccessToken(personId), refreshToken, sessionId: session.id, expiresInSeconds: 900, sessionExpiresAt: expiresAt.toISOString() };
}

export function refreshTokenFromRequest(request: Request, input: Record<string, unknown>) {
  const cookie = request.headers.get("cookie")?.match(/paymates_refresh=([^;]+)/)?.[1];
  return asString(input.refreshToken, cookie ?? "");
}

export const unauthorized = (c: any) => c.json({ code: "UNAUTHORIZED", message: "Cần đăng nhập." }, 401);
