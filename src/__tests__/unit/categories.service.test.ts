import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPrismaCategory = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}));

const mockPrismaEvent = vi.hoisted(() => ({
  count: vi.fn(),
}));

const mockPrismaUserInterest = vi.hoisted(() => ({
  count: vi.fn(),
}));

vi.mock("../../lib/prisma.js", () => ({
  prisma: {
    category: mockPrismaCategory,
    event: mockPrismaEvent,
    userInterest: mockPrismaUserInterest,
  },
}));

vi.mock("../../lib/redis.js", () => ({
  invalidateEventCache: vi.fn(),
}));

import { CategoriesService } from "../../modules/categories/categories.service.js";
import * as redisModule from "../../lib/redis.js";

function makeCategory(overrides: Record<string, unknown> = {}) {
  return {
    id: "cat-1",
    name: "Музика",
    slug: "music",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function serialize(c: ReturnType<typeof makeCategory>) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    isActive: c.isActive,
    createdAt: (c.createdAt as Date).toISOString(),
    updatedAt: (c.updatedAt as Date).toISOString(),
  };
}

describe("CategoriesService", () => {
  let service: CategoriesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new CategoriesService();
  });

  describe("list", () => {
    it("should list only active categories for the public", async () => {
      mockPrismaCategory.findMany.mockResolvedValue([makeCategory()]);

      const result = await service.list(false);
      expect(result).toEqual([serialize(makeCategory())]);
      expect(mockPrismaCategory.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isActive: true } }),
      );
    });

    it("should list all categories for admins", async () => {
      mockPrismaCategory.findMany.mockResolvedValue([
        makeCategory(),
        makeCategory({ id: "cat-2", name: "Old", slug: "old", isActive: false }),
      ]);

      const result = await service.list(true);
      expect(result).toHaveLength(2);
      expect(mockPrismaCategory.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });
  });

  describe("create", () => {
    it("should create a category and invalidate the event cache", async () => {
      mockPrismaCategory.create.mockResolvedValue(makeCategory());

      const result = await service.create({ name: "Музика", slug: "music" });
      expect(result).toEqual(serialize(makeCategory()));
      expect(redisModule.invalidateEventCache).toHaveBeenCalled();
    });

    it("should map Prisma P2002 to 409 CATEGORY_DUPLICATE", async () => {
      mockPrismaCategory.create.mockRejectedValue({ code: "P2002" });

      await expect(
        service.create({ name: "Музика", slug: "music" }),
      ).rejects.toMatchObject({ statusCode: 409, code: "CATEGORY_DUPLICATE" });
      expect(redisModule.invalidateEventCache).not.toHaveBeenCalled();
    });
  });

  describe("update", () => {
    it("should rename a category and invalidate the event cache", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(makeCategory());
      mockPrismaCategory.update.mockResolvedValue(
        makeCategory({ name: "Музика та концерти" }),
      );

      const result = await service.update("cat-1", { name: "Музика та концерти" });
      expect(result?.name).toBe("Музика та концерти");
      expect(result?.slug).toBe("music");
      expect(redisModule.invalidateEventCache).toHaveBeenCalled();
    });

    it("should deactivate a category", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(makeCategory());
      mockPrismaCategory.update.mockResolvedValue(makeCategory({ isActive: false }));

      const result = await service.update("cat-1", { isActive: false });
      expect(result?.isActive).toBe(false);
    });

    it("should return null when not found", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(null);

      expect(await service.update("nope", { name: "Nope" })).toBeNull();
      expect(mockPrismaCategory.update).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    beforeEach(() => {
      mockPrismaEvent.count.mockResolvedValue(0);
      mockPrismaUserInterest.count.mockResolvedValue(0);
    });

    it("should delete an unreferenced category and invalidate the event cache", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(makeCategory());
      mockPrismaCategory.delete.mockResolvedValue(makeCategory());

      expect(await service.delete("cat-1")).toBe(true);
      expect(redisModule.invalidateEventCache).toHaveBeenCalled();
    });

    it("should return false when not found", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(null);

      expect(await service.delete("nope")).toBe(false);
      expect(mockPrismaCategory.delete).not.toHaveBeenCalled();
    });

    it("should block delete of a category referenced by events with 409", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(makeCategory());
      mockPrismaEvent.count.mockResolvedValue(2);

      await expect(service.delete("cat-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "CATEGORY_IN_USE",
      });
      expect(mockPrismaCategory.delete).not.toHaveBeenCalled();
    });

    it("should block delete of a category referenced by interests with 409", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(makeCategory());
      mockPrismaUserInterest.count.mockResolvedValue(1);

      await expect(service.delete("cat-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "CATEGORY_IN_USE",
      });
      expect(mockPrismaCategory.delete).not.toHaveBeenCalled();
    });
  });
});
