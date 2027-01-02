import "dotenv/config";

function createMockPrisma() {
    const noOp = {
        findMany: async () => [],
        findFirst: async () => null,
        findUnique: async () => null,
        findUniqueOrThrow: async () => { throw new Error("Database not connected"); },
        count: async () => 0,
        aggregate: async () => ({ _sum: { amount: 0 }, _count: { id: 0 } }),
        groupBy: async () => [],
        create: async (d) => d?.data ?? {},
        createMany: async () => ({ count: 0 }),
        update: async (d) => d?.data ?? {},
        upsert: async (d) => d?.create ?? d?.update ?? {},
        delete: async () => ({}),
        deleteMany: async () => ({ count: 0 })
    };
    return new Proxy({}, {
        get: (_, prop) => {
            if (prop === "$queryRaw") return async () => [{ "?column?": 1 }];
            if (prop === "$transaction") return async (fn) => (typeof fn === "function" ? fn(prisma) : []);
            if (prop === "$disconnect" || prop === "$connect") return async () => {};
            return noOp;
        }
    });
}

let prisma;
try {
    if (!process.env.DATABASE_URL) {
        throw new Error("DATABASE_URL not set");
    }
    const { PrismaPg } = await import("@prisma/adapter-pg");
    const { PrismaClient } = await import("../generated/prisma/client.ts");
    const adapter = new PrismaPg({
        connectionString: process.env.DATABASE_URL
    });
    prisma = new PrismaClient({ adapter });
} catch {
    console.warn("[AI Studio] Database not connected — using mock Prisma client");
    prisma = createMockPrisma();
}

export { prisma };