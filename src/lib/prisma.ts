// Façade-singleton over Prisma. Every server-side caller imports the
// same client instance. A globalThis cache survives the dev-mode HMR
// reloads that would otherwise spawn a fresh client on every code edit
// and exhaust Postgres' connection pool within minutes.
import { PrismaClient } from "@prisma/client";

// Singleton pattern: prevents Next.js dev-mode hot-reload from creating
// multiple PrismaClient instances and exhausting the Postgres connection pool.
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
