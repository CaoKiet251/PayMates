import { Hono } from "hono";
import { asString, createSession, hashPassword, hashToken, personView, prisma, readBody, refreshTokenFromRequest, verifyPassword } from "./shared.js";

export const authRoutes = new Hono();

authRoutes.get("/terms/current", (c) => c.json({ version: "2026-11-demo", summary: "Điều khoản phân bổ công nợ khách quan và bảo mật danh tính thành viên PayMates.", termsUrl: "/terms" }));

authRoutes.post("/register", async (c) => {
  const input = await readBody(c.req.raw);
  const email = asString(input.email).toLowerCase();
  const displayName = asString(input.displayName);
  if (!email || !displayName || asString(input.password).length < 8 || input.acceptedTerms !== true) return c.json({ code: "VALIDATION_ERROR", message: "Email, tên, mật khẩu tối thiểu 8 ký tự và điều khoản là bắt buộc." }, 422);
  if (await prisma.person.findUnique({ where: { accountKey: email } })) return c.json({ code: "EMAIL_EXISTS", message: "Email đã được đăng ký." }, 409);
  const person = await prisma.person.create({ data: { displayName, accountKey: email, passwordHash: hashPassword(asString(input.password)), termsAcceptances: { create: { termsVersion: asString(input.termsVersion, "2026-11-demo") } } } });
  return c.json({ ...(await createSession(person.id, Boolean(input.rememberMe))), tokenType: "Bearer", person: personView(person) }, 201);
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
  const session = token ? await prisma.authSession.findUnique({ where: { refreshTokenHash: hashToken(token) }, include: { person: true } }) : null;
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return c.json({ code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." }, 401);
  await prisma.authSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  return c.json({ ...(await createSession(session.personId, session.rememberMe)), tokenType: "Bearer", person: personView(session.person) });
});

authRoutes.post("/logout", async (c) => {
  const input = await readBody(c.req.raw);
  const token = refreshTokenFromRequest(c.req.raw, input);
  if (token) await prisma.authSession.updateMany({ where: { refreshTokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  return c.body(null, 204);
});
