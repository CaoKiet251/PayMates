import { Hono } from "hono";
import { asString, contactView, getActor, prisma, readBody, unauthorized, workspacePeople } from "./shared.js";

export const groupRoutes = new Hono();

function groupView(group: any, actorId: string) {
  return { id: group.id, name: group.name, description: group.description, emoji: group.emoji, memberCount: group.members.length, memberNames: group.members.map((member: any) => member.person.displayName), members: group.members.map((member: any) => contactView(member.person, actorId)) };
}

groupRoutes.get("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const groups = await prisma.savedGroup.findMany({ where: { ownerPersonId: actor.id, archivedAt: null }, include: { members: { include: { person: true } } }, orderBy: { createdAt: "desc" } });
  return c.json({ items: groups.map((group: any) => groupView(group, actor.id)), nextCursor: null });
});

groupRoutes.post("/", async (c) => {
  const actor = await getActor(c.req.raw); if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const names = Array.isArray(input.memberNames) ? input.memberNames.map((name) => asString(name)).filter(Boolean) : [];
  const group = await prisma.$transaction(async (db: typeof prisma) => {
    const memberIds = new Set<string>();
    for (const name of new Set(names)) {
      if (name === actor.displayName) continue;
      const existing = await db.person.findFirst({ where: { ...workspacePeople(actor.id), displayName: name } });
      const person = existing ?? await db.person.create({ data: { contactOwnerId: actor.id, displayName: name } });
      memberIds.add(person.id);
    }
    return db.savedGroup.create({ data: { ownerPersonId: actor.id, name: asString(input.name, "Nhóm mới"), description: asString(input.description) || null, emoji: asString(input.emoji, "👥"), members: { create: [{ personId: actor.id, role: "OWNER" }, ...Array.from(memberIds, (personId) => ({ personId, role: "MEMBER" }))] } }, include: { members: { include: { person: true } } } });
  });
  return c.json(groupView(group, actor.id), 201);
});

groupRoutes.patch("/:groupId", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const input = await readBody(c.req.raw);
  const group = await prisma.savedGroup.update({ where: { id: c.req.param("groupId"), ownerPersonId: actor.id }, data: {
    name: input.name !== undefined ? asString(input.name) : undefined,
    description: input.description !== undefined ? asString(input.description) || null : undefined,
    emoji: input.emoji !== undefined ? asString(input.emoji) || null : undefined,
  }, include: { members: { include: { person: true } } }});
  return c.json(groupView(group, actor.id));
});
