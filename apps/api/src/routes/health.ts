import { createRoute, z } from "@hono/zod-openapi";

const ServiceName = z.literal("api");

export const healthResponseSchema = z
  .object({
    status: z.literal("ok"),
    service: ServiceName
  })
  .openapi("HealthResponse");

export const readyResponseSchema = z
  .object({
    status: z.literal("ok"),
    service: ServiceName,
    database: z.literal("up")
  })
  .openapi("ReadyResponse");

export const notReadyResponseSchema = z
  .object({
    status: z.literal("not_ready"),
    service: ServiceName,
    database: z.literal("down")
  })
  .openapi("NotReadyResponse");

export const healthzRoute = createRoute({
  method: "get",
  path: "/healthz",
  tags: ["system"],
  summary: "Check whether the API process is running",
  responses: {
    200: {
      description: "The API process is running",
      content: {
        "application/json": {
          schema: healthResponseSchema
        }
      }
    }
  }
});

export const readyzRoute = createRoute({
  method: "get",
  path: "/readyz",
  tags: ["system"],
  summary: "Check whether the API can reach PostgreSQL",
  responses: {
    200: {
      description: "The API and PostgreSQL are ready",
      content: {
        "application/json": {
          schema: readyResponseSchema
        }
      }
    },
    503: {
      description: "PostgreSQL is not ready",
      content: {
        "application/json": {
          schema: notReadyResponseSchema
        }
      }
    }
  }
});
