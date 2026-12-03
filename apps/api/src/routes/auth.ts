import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { prisma } from "../lib/prisma.js";
import { ACCESS_TOKEN_LIFETIME, asString, createSession, hashPassword, hashToken, personView, readBody, refreshTokenFromRequest, unauthorized, verifyPassword } from "./shared.js";

export const authRoutes = new Hono();

authRoutes.get("/terms/current", (c) => c.json({ version: "2026-11-demo", summary: "Điều khoản phân bổ công nợ khách quan và bảo mật danh tính thành viên PayMates.", termsUrl: "/terms" }));

authRoutes.post("/register", async (c) => {
  const input = await readBody(c.req.raw);
  const email = asString(input.email).toLowerCase();
  const displayName = asString(input.displayName);
  if (!email || !displayName || asString(input.password).length < 8 || input.acceptedTerms !== true) return c.json({ code: "VALIDATION_ERROR", message: "Email, tên, mật khẩu tối thiểu 8 ký tự và điều khoản là bắt buộc." }, 422);
  if (await prisma.person.findUnique({ where: { accountKey: email } })) return c.json({ code: "EMAIL_EXISTS", message: "Email đã được đăng ký." }, 409);
  const passwordHash = hashPassword(asString(input.password));
  const result = await prisma.$transaction(async (db) => {
    const person = await db.person.create({ data: { displayName, accountKey: email, passwordHash, termsAcceptances: { create: { termsVersion: asString(input.termsVersion, "2026-11-demo") } } } });
    const session = await createSession(person.id, Boolean(input.rememberMe), db);
    return { ...session, tokenType: "Bearer", person: personView(person) };
  });
  return c.json(result, 201);
});

authRoutes.post("/login", async (c) => {
  const input = await readBody(c.req.raw);
  const person = await prisma.person.findUnique({ where: { accountKey: asString(input.email).toLowerCase() } });
  if (!person || !verifyPassword(asString(input.password), person.passwordHash)) return c.json({ code: "INVALID_CREDENTIALS", message: "Email hoặc mật khẩu không đúng." }, 401);
  return c.json({ ...(await createSession(person.id, Boolean(input.rememberMe))), tokenType: "Bearer", person: personView(person) });
});

authRoutes.post("/refresh", async (c) => {
  const input = await readBody(c.req.raw);
  const token = refreshTokenFromRequest(c.req.raw, input);
  if (!token) return unauthorized(c);
  const result = await prisma.$transaction(async (db) => {
    const [locked] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM auth_session WHERE refresh_token_hash = ${hashToken(token)}
        AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP FOR UPDATE
    `;
    if (!locked) return null;
    const session = await db.authSession.findUniqueOrThrow({ where: { id: locked.id }, include: { person: true } });
    const now = Date.now();
    if (session.expiresAt.getTime() <= now) return null;
    // The deployed client can refresh several parallel requests with the same token.
    const recent = session.lastRefreshedAt && now - session.lastRefreshedAt.getTime() < 30_000;
    const refreshedAt = recent ? session.lastRefreshedAt! : new Date(now);
    const accessToken = createHmac("sha256", token).update(refreshedAt.toISOString()).digest("base64url");
    if (!recent) {
      await db.authSession.update({ where: { id: session.id }, data: { accessTokenHash: hashToken(accessToken), lastRefreshedAt: refreshedAt } });
    }
    const expiry = Math.min(session.expiresAt.getTime(), refreshedAt.getTime() + ACCESS_TOKEN_LIFETIME * 1000);
    return {
      accessToken,
      refreshToken: token,
      sessionId: session.id,
      expiresInSeconds: Math.floor((expiry - now) / 1000),
      sessionExpiresAt: session.expiresAt.toISOString(),
      tokenType: "Bearer",
      person: personView(session.person)
    };
  });
  return result ? c.json(result) : c.json({ code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." }, 401);
});

authRoutes.post("/logout", async (c) => {
  const input = await readBody(c.req.raw);
  const token = refreshTokenFromRequest(c.req.raw, input);
  if (token) await prisma.authSession.updateMany({ where: { refreshTokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  return c.body(null, 204);
});
