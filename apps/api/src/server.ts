import { serve } from "@hono/node-server";
import app from "./app.js";
import { env } from "./config/env.js";

console.log(`PayMates API listening on http://${env.HOST}:${env.PORT}`);

serve({
  fetch: app.fetch,
  hostname: env.HOST,
  port: env.PORT
});
