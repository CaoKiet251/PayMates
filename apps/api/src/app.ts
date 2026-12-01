import { OpenAPIHono } from "@hono/zod-openapi";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { env } from "./config/env.js";
import { Prisma } from "./generated/client.js";
import { prisma } from "./lib/prisma.js";
import {
  healthResponseSchema,
  healthzRoute,
  notReadyResponseSchema,
  readyResponseSchema,
  readyzRoute
} from "./routes/health.js";
import { uiDomain } from "./routes/ui-domain.js";

const api = new OpenAPIHono();

api.openapi(healthzRoute, (c) =>
  c.json(
    healthResponseSchema.parse({
      status: "ok",
      service: "api"
    }),
    200
  )
);

api.openapi(readyzRoute, async (c) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    return c.json(
      readyResponseSchema.parse({
        status: "ok",
        service: "api",
        database: "up"
      }),
      200
    );
  } catch {
    return c.json(
      notReadyResponseSchema.parse({
        status: "not_ready",
        service: "api",
        database: "down"
      }),
      503
    );
  }
});

// Domain endpoints used by the PayMates UI. These are kept under the same
// versioned API prefix as the health endpoints so the web app can use one
// origin in development and in Docker.
api.route("/", uiDomain);

api.doc31("/openapi.json", {
  openapi: "3.1.0",
  info: {
    title: "PayMates API foundation",
    version: "0.2.0",
    description:
      "Health and readiness endpoints for the PayMates local foundation. The domain contract is maintained in document/openapi.yaml."
  },
  servers: [{ url: "/api/v1", description: "Relative API base path" }]
});

const app = new Hono();

if (env.API_WEB_ORIGIN) {
  app.use("/api/v1/*", cors({
    origin: env.API_WEB_ORIGIN,
    allowHeaders: ["Authorization", "Content-Type"],
    allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    maxAge: 600
  }));
}
app.route("/api/v1", api);

app.get("/", (c) =>
  c.json({
    name: "PayMates API",
    health: "/api/v1/healthz",
    readiness: "/api/v1/readyz",
    openapi: "/api/v1/openapi.json"
  })
);

app.notFound((c) => c.json({ code: "NOT_FOUND", message: "Route not found" }, 404));

app.onError((error, c) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return c.json({ code: "NOT_FOUND", message: "Không tìm thấy dữ liệu." }, 404);
  }
  console.error(error);
  return c.json({ code: "INTERNAL_SERVER_ERROR", message: "Internal server error" }, 500);
});

export default app;
