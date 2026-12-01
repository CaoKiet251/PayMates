import { Hono } from "hono";
import { asString, getActor, personView, prisma, readBody, unauthorized } from "./shared.js";

export const groupRoutes = new Hono();

groupRoutes.get("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const groups = await prisma.savedGroup.findMany({ where: { ownerPersonId: actor.id, archivedAt: null }, include: { members: { include: { person: true } } }, orderBy: { createdAt: "desc" } });
  return c.json({ items: groups.map((group: any) => ({ id: group.id, name: group.name, description: group.description, emoji: group.emoji, memberCount: group.members.length, memberNames: group.members.map((member: any) => member.person.displayName), members: group.members.map((member: any) => personView(member.person)) })), nextCursor: null });
});

groupRoutes.post("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const names = Array.isArray(input.memberNames) ? input.memberNames.map((name) => asString(name)).filter(Boolean) : [];
  const members = await Promise.all(names.map(async (name) => prisma.person.findFirst({ where: { displayName: name } }) ?? prisma.person.create({ data: { displayName: name } })));
  const group = await prisma.savedGroup.create({ data: { ownerPersonId: actor.id, name: asString(input.name, "Nhóm mới"), description: asString(input.description) || null, emoji: asString(input.emoji, "👥"), members: { create: [{ personId: actor.id, role: "OWNER" }, ...members.filter((person: any) => person.id !== actor.id).map((person: any) => ({ personId: person.id, role: "MEMBER" }))] } }, include: { members: { include: { person: true } } } });
  return c.json({ id: group.id, name: group.name, description: group.description, emoji: group.emoji, memberCount: group.members.length, memberNames: group.members.map((member: any) => member.person.displayName), members: group.members.map((member: any) => personView(member.person)) }, 201);
});

groupRoutes.patch("/:groupId", async (c) => {
  const input = await readBody(c.req.raw);
  const group = await prisma.savedGroup.update({ where: { id: c.req.param("groupId") }, data: {
    name: input.name !== undefined ? asString(input.name) : undefined,
    description: input.description !== undefined ? asString(input.description) || null : undefined,
    emoji: input.emoji !== undefined ? asString(input.emoji) || null : undefined,
  }, include: { members: { include: { person: true } } }});
  return c.json({ id: group.id, name: group.name, description: group.description, emoji: group.emoji, memberCount: group.members.length, memberNames: group.members.map((member: any) => member.person.displayName), members: group.members.map((member: any) => personView(member.person)) });
});
