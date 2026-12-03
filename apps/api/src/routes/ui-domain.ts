import { Hono } from "hono";
import { authRoutes } from "./auth.js";
import { activityRoutes } from "./activities.js";
import { groupRoutes } from "./groups.js";
import { peopleRoutes } from "./people.js";
import { receiptImageRoutes } from "./receipt-images.js";
import { receiptRoutes } from "./receipts.js";
import { settlementRoutes } from "./settlements.js";
import { aiRoutes } from "./ai.js";
import { getActor, personView, unauthorized } from "./shared.js";
import { zaloPersonalReminderRoutes } from "./zalo-personal-reminders.js";
import { zaloRoutes } from "./zalo.js";

/**
 * UI-facing API composition root.
 * Each domain owns its routes; this file only defines the public URL layout.
 */
export const uiDomain = new Hono();

uiDomain.get("/me", async (c) => {
  const person = await getActor(c.req.raw);
  return person ? c.json({ person: personView(person) }) : unauthorized(c);
});

uiDomain.route("/auth", authRoutes);
uiDomain.route("/people", peopleRoutes);
uiDomain.route("/groups", groupRoutes);
uiDomain.route("/activities", activityRoutes);
uiDomain.route("/", receiptRoutes);
uiDomain.route("/", receiptImageRoutes);
uiDomain.route("/", settlementRoutes);
uiDomain.route("/ai", aiRoutes);
uiDomain.route("/zalo", zaloRoutes);

uiDomain.route("/zalo", zaloPersonalReminderRoutes);
