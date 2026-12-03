import { Hono } from "hono";
import { asString, contactView, getActor, personView, prisma, readBody, unauthorized, workspacePeople } from "./shared.js";

export const peopleRoutes = new Hono();

peopleRoutes.get("/me", async (c) => { const person = await getActor(c.req.raw); return person ? c.json({ person: personView(person) }) : unauthorized(c); });
peopleRoutes.get("/", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const q = c.req.query("q")?.toLowerCase();
  const people = await prisma.person.findMany({ where: workspacePeople(actor.id), orderBy: { displayName: "asc" }, take: 100 });
  return c.json({ items: people.filter((person: any) => !q || person.displayName.toLowerCase().includes(q) || person.accountKey?.toLowerCase().includes(q)).map((person: any) => contactView(person, actor.id)) });
});
peopleRoutes.post("/", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const displayName = asString(input.displayName || input.name);
  if (!displayName) return c.json({ code: "VALIDATION_ERROR", message: "Tên thành viên là bắt buộc." }, 422);
  const person = await prisma.person.create({ data: { contactOwnerId: actor.id, displayName, phone: asString(input.phone) || null, bankName: asString(input.bank) || null, bankAccount: asString(input.accountNumber) || null, bankHolder: asString(input.accountHolder) || null } });
  return c.json(personView(person), 201);
});

peopleRoutes.patch("/:personId", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const person = await prisma.person.update({ where: { id: c.req.param("personId"), OR: [{ id: actor.id }, { contactOwnerId: actor.id }] }, data: {
    displayName: input.displayName !== undefined || input.name !== undefined ? asString(input.displayName || input.name) : undefined,
    phone: input.phone !== undefined ? asString(input.phone) || null : undefined,
    bankName: input.bank !== undefined ? asString(input.bank) || null : undefined,
    bankAccount: input.accountNumber !== undefined ? asString(input.accountNumber) || null : undefined,
    bankHolder: input.accountHolder !== undefined ? asString(input.accountHolder) || null : undefined,
  }});
  return c.json(personView(person));
});
