import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client.js";
import { env } from "../config/env.js";
import { dataApiTarget, prismaDataApiAdapter } from "./data-api.js";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

const target = dataApiTarget();
const adapter = target
  ? prismaDataApiAdapter(target)
  : new PrismaPg({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter
  });

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
