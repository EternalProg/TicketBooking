import { describe, it, expect, vi, beforeEach } from "vitest";
import { CategoriesService } from "../../modules/categories/categories.service.js";
import type {
  CategoryRecord,
  CategoryRepository,
} from "../../repositories/category.repository.js";
import type { EventNotifier, ObserverEvent } from "../../observers/booking.observer.js";
import type { CategoryResponse } from "../../types/responses.js";

class RecordingObserver implements EventNotifier {
  events: ObserverEvent[] = [];

  async notify(event: ObserverEvent): Promise<void> {
    this.events.push(event);
  }
}

class FakeCategoryRepository implements CategoryRepository {
  listCalls: Array<boolean | undefined> = [];
  listResult: CategoryResponse[] = [];
  findByIdCalls: string[] = [];
  foundById: CategoryRecord | null = null;
  createCalls: Array<{ name: string; slug: string }> = [];
  createResult!: CategoryResponse;
  createError: unknown = null;
  updateCalls: Array<{ id: string; data: { name?: string; isActive?: boolean } }> = [];
  updateResult!: CategoryResponse;
  updateError: unknown = null;
  deleteCalls: string[] = [];
  eventCount = 0;
  interestCount = 0;

  async list(isAdmin = false): Promise<CategoryResponse[]> {
    this.listCalls.push(isAdmin);
    return this.listResult;
  }

  async findById(id: string) {
    this.findByIdCalls.push(id);
    return this.foundById;
  }

  async findByIdOrSlug(_raw: string) {
    return null;
  }

  async create(data: { name: string; slug: string }): Promise<CategoryResponse> {
    this.createCalls.push(data);
    if (this.createError) throw this.createError;
    return this.createResult;
  }

  async update(
    id: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<CategoryResponse> {
    this.updateCalls.push({ id, data });
    if (this.updateError) throw this.updateError;
    return this.updateResult;
  }

  async delete(id: string): Promise<void> {
    this.deleteCalls.push(id);
  }

  async countEvents(_categoryId: string): Promise<number> {
    return this.eventCount;
  }

  async countInterests(_categoryId: string): Promise<number> {
    return this.interestCount;
  }
}

function makeCategory(overrides: Record<string, unknown> = {}): CategoryRecord {
  return {
    id: "cat-1",
    name: "Музика",
    slug: "music",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  } as CategoryRecord;
}

function serialize(c: CategoryRecord): CategoryResponse {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    isActive: c.isActive,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

describe("CategoriesService", () => {
  let service: CategoriesService;
  let categories: FakeCategoryRepository;
  let observer: RecordingObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    categories = new FakeCategoryRepository();
    observer = new RecordingObserver();
    service = new CategoriesService(categories, observer);
  });

  describe("list", () => {
    it("should list only active categories for the public", async () => {
      categories.listResult = [serialize(makeCategory())];

      const result = await service.list(false);
      expect(result).toEqual([serialize(makeCategory())]);
      expect(categories.listCalls).toEqual([false]);
    });

    it("should list all categories for admins", async () => {
      categories.listResult = [
        serialize(makeCategory()),
        serialize(
          makeCategory({ id: "cat-2", name: "Old", slug: "old", isActive: false }),
        ),
      ];

      const result = await service.list(true);
      expect(result).toHaveLength(2);
      expect(categories.listCalls).toEqual([true]);
    });
  });

  describe("create", () => {
    it("should create a category and notify the observer", async () => {
      categories.createResult = serialize(makeCategory());

      const result = await service.create({ name: "Музика", slug: "music" });
      expect(result).toEqual(serialize(makeCategory()));
      expect(categories.createCalls).toEqual([{ name: "Музика", slug: "music" }]);
      expect(observer.events).toEqual([{ type: "category.mutated" }]);
    });

    it("should map Prisma P2002 to 409 CATEGORY_DUPLICATE", async () => {
      categories.createError = { code: "P2002" };

      await expect(
        service.create({ name: "Музика", slug: "music" }),
      ).rejects.toMatchObject({ statusCode: 409, code: "CATEGORY_DUPLICATE" });
      expect(observer.events).toHaveLength(0);
    });
  });

  describe("update", () => {
    it("should rename a category and notify the observer", async () => {
      categories.foundById = makeCategory();
      categories.updateResult = serialize(makeCategory({ name: "Музика та концерти" }));

      const result = await service.update("cat-1", { name: "Музика та концерти" });
      expect(result?.name).toBe("Музика та концерти");
      expect(result?.slug).toBe("music");
      expect(categories.updateCalls).toEqual([
        { id: "cat-1", data: { name: "Музика та концерти" } },
      ]);
      expect(observer.events).toEqual([{ type: "category.mutated" }]);
    });

    it("should map Prisma P2002 on rename to 409 CATEGORY_DUPLICATE", async () => {
      categories.foundById = makeCategory();
      categories.updateError = { code: "P2002" };

      await expect(service.update("cat-1", { name: "Театр" })).rejects.toMatchObject({
        statusCode: 409,
        code: "CATEGORY_DUPLICATE",
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should deactivate a category", async () => {
      categories.foundById = makeCategory();
      categories.updateResult = serialize(makeCategory({ isActive: false }));

      const result = await service.update("cat-1", { isActive: false });
      expect(result?.isActive).toBe(false);
      expect(observer.events).toEqual([{ type: "category.mutated" }]);
    });

    it("should return null when not found", async () => {
      categories.foundById = null;

      expect(await service.update("nope", { name: "Nope" })).toBeNull();
      expect(categories.updateCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });
  });

  describe("delete", () => {
    beforeEach(() => {
      categories.eventCount = 0;
      categories.interestCount = 0;
      categories.foundById = makeCategory();
    });

    it("should delete an unreferenced category and notify the observer", async () => {
      expect(await service.delete("cat-1")).toBe(true);
      expect(categories.deleteCalls).toEqual(["cat-1"]);
      expect(observer.events).toEqual([{ type: "category.mutated" }]);
    });

    it("should return false when not found", async () => {
      categories.foundById = null;

      expect(await service.delete("nope")).toBe(false);
      expect(categories.deleteCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should block delete of a category referenced by events with 409", async () => {
      categories.eventCount = 2;

      await expect(service.delete("cat-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "CATEGORY_IN_USE",
      });
      expect(categories.deleteCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should block delete of a category referenced by interests with 409", async () => {
      categories.interestCount = 1;

      await expect(service.delete("cat-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "CATEGORY_IN_USE",
      });
      expect(categories.deleteCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });
  });
});
