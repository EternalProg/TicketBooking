import { beforeAll, beforeEach, afterAll } from "vitest";
import { buildApp } from "../../app.js";
import { createProductionDependencies } from "../../dependencies.production.js";
import { connectRedis, disconnectRedis } from "../../lib/redis.js";
import { prisma } from "../../lib/prisma.js";
import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { CATEGORY_SEED_DATA } from "../../modules/categories/category-data.js";

let app: FastifyInstance;
let hashedAdminPassword: string;
let hashedUserPassword: string;

function assertIntegrationDatabase(): void {
  const databaseUrl = process.env["DATABASE_URL"];

  if (!databaseUrl) {
    throw new Error("Integration tests require DATABASE_URL.");
  }

  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");

  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Integration tests refused to use non-test database "${databaseName}".`,
    );
  }
}

beforeAll(async () => {
  assertIntegrationDatabase();
  await connectRedis();
  app = await buildApp(createProductionDependencies());
  await app.ready();
  [hashedAdminPassword, hashedUserPassword] = await Promise.all([
    bcrypt.hash("admin123", 4),
    bcrypt.hash("user123", 4),
  ]);
});

afterAll(async () => {
  await app.close();
  await disconnectRedis();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.booking.deleteMany();
  await prisma.userInterest.deleteMany();
  await prisma.organizerRequest.deleteMany();
  await prisma.event.deleteMany();
  await prisma.category.deleteMany();
  await prisma.user.deleteMany();

  await prisma.user.createMany({
    data: [
      {
        id: "test-admin-id",
        email: "admin@test.com",
        password: hashedAdminPassword,
        name: "Admin",
        role: "ADMIN",
      },
      {
        id: "test-user-id",
        email: "user@test.com",
        password: hashedUserPassword,
        name: "User",
        role: "USER",
      },
    ],
  });

  await prisma.category.createMany({
    data: CATEGORY_SEED_DATA.map((entry) => ({
      id: `test-cat-${entry.slug}`,
      name: entry.name,
      slug: entry.slug,
      isActive: true,
    })),
  });

  await prisma.event.createMany({
    data: [
      {
        id: "test-event-1",
        title: "Test Event 1",
        description: "Description 1",
        date: new Date("2028-06-01T18:00:00Z"),
        location: "Location 1",
        totalTickets: 100,
        availableTickets: 100,
        price: 50,
        status: "PUBLISHED",
        categoryId: "test-cat-music",
        createdById: "test-admin-id",
      },
    ],
  });
});

export { app };
