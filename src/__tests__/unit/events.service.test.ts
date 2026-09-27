import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPrismaEvent = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  count: vi.fn(),
}));

const mockPrismaCategory = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
}));

const mockPrismaBooking = vi.hoisted(() => ({
  count: vi.fn(),
}));

vi.mock("../../lib/prisma.js", () => ({
  prisma: {
    event: mockPrismaEvent,
    category: mockPrismaCategory,
    booking: mockPrismaBooking,
  },
}));

const mockRedis = vi.hoisted(() => ({
  getCachedEventList: vi.fn(),
  cacheEventList: vi.fn(),
  getCachedEvent: vi.fn(),
  cacheEvent: vi.fn(),
  invalidateEventCache: vi.fn(),
}));

vi.mock("../../lib/redis.js", () => mockRedis);

import { EventsService } from "../../modules/events/events.service.js";

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "event-1",
    title: "Test Event",
    description: "Description",
    date: new Date("2028-06-01T18:00:00Z"),
    location: "Location",
    totalTickets: 100,
    availableTickets: 100,
    price: 50,
    imageUrl: null,
    status: "PUBLISHED",
    categoryId: "cat-music",
    category: { id: "cat-music", name: "Музика", slug: "music" },
    createdBy: { id: "admin-1", name: "Admin" },
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function serialize(e: ReturnType<typeof makeEvent>) {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    date: (e.date as Date).toISOString(),
    location: e.location,
    totalTickets: e.totalTickets,
    availableTickets: e.availableTickets,
    price: Number(e.price),
    imageUrl: e.imageUrl,
    status: e.status,
    category: e.category,
    createdBy: e.createdBy,
    createdAt: (e.createdAt as Date).toISOString(),
  };
}

describe("EventsService", () => {
  let service: EventsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new EventsService();
  });

  describe("list", () => {
    const params = { page: 1, limit: 10 };

    it("should return cached data when available", async () => {
      const cached = {
        data: [serialize(makeEvent())],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };
      mockRedis.getCachedEventList.mockResolvedValue(cached);

      const result = await service.list(params);
      expect(result).toEqual(cached);
      expect(mockPrismaEvent.findMany).not.toHaveBeenCalled();
    });

    it("should restrict public listing to future published events", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await service.list(params);
      expect(mockPrismaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: "PUBLISHED",
            date: expect.objectContaining({ gt: expect.any(Date) }),
          }),
        }),
      );
    });

    it("should let admins filter by status without the public visibility guard", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await service.list({ ...params, isAdmin: true, status: "DRAFT" });
      expect(mockPrismaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: "DRAFT" } }),
      );
    });

    it("should query Prisma and cache on miss", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([makeEvent()]);
      mockPrismaEvent.count.mockResolvedValue(1);

      const result = await service.list(params);
      expect(result.data).toHaveLength(1);
      expect(result.pagination.total).toBe(1);
      expect(mockRedis.cacheEventList).toHaveBeenCalled();
    });

    it("should resolve category slug to categoryId", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaCategory.findFirst.mockResolvedValue({ id: "cat-1", isActive: true });
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await service.list({ ...params, category: "music" });
      expect(mockPrismaCategory.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { OR: [{ id: "music" }, { slug: "music" }] },
        }),
      );
      expect(mockPrismaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ categoryId: "cat-1" }),
        }),
      );
    });

    it("should reject unknown category filter with 400 and stable code", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaCategory.findFirst.mockResolvedValue(null);

      await expect(service.list({ ...params, category: "nope" })).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });
      expect(mockPrismaEvent.findMany).not.toHaveBeenCalled();
    });

    it("should reject inactive category filter for non-admins but allow it for admins", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaCategory.findFirst.mockResolvedValue({ id: "cat-1", isActive: false });
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await expect(service.list({ ...params, category: "music" })).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });

      const result = await service.list({
        ...params,
        category: "music",
        isAdmin: true,
      });
      expect(result.pagination.total).toBe(0);
    });

    it("should search by title or description", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await service.list({ ...params, search: "Test" });
      expect(mockPrismaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ title: { contains: "Test" } }, { description: { contains: "Test" } }],
          }),
        }),
      );
    });

    it("should handle pagination", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(25);

      const result = await service.list({ page: 3, limit: 10 });
      expect(result.pagination).toEqual({ page: 3, limit: 10, total: 25, totalPages: 3 });
    });

    it("should filter by date range", async () => {
      mockRedis.getCachedEventList.mockResolvedValue(null);
      mockPrismaEvent.findMany.mockResolvedValue([]);
      mockPrismaEvent.count.mockResolvedValue(0);

      await service.list({
        page: 1,
        limit: 10,
        isAdmin: true,
        dateFrom: "2028-06-01T00:00:00Z",
        dateTo: "2028-07-01T00:00:00Z",
      });
      expect(mockPrismaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            date: {
              gte: new Date("2028-06-01T00:00:00Z"),
              lte: new Date("2028-07-01T00:00:00Z"),
            },
          }),
        }),
      );
    });
  });

  describe("getById", () => {
    it("should return cached event when available", async () => {
      const cached = serialize(makeEvent());
      mockRedis.getCachedEvent.mockResolvedValue(cached);

      const result = await service.getById("event-1");
      expect(result).toEqual(cached);
      expect(mockPrismaEvent.findUnique).not.toHaveBeenCalled();
    });

    it("should hide cached non-published events from non-admins", async () => {
      const cached = serialize(makeEvent({ status: "DRAFT" }));
      mockRedis.getCachedEvent.mockResolvedValue(cached);

      const anonymous = await service.getById("event-1");
      expect(anonymous).toBeNull();

      const admin = await service.getById("event-1", true);
      expect(admin).toEqual(cached);
    });

    it("should query Prisma and cache on miss", async () => {
      mockRedis.getCachedEvent.mockResolvedValue(null);
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());

      const result = await service.getById("event-1");
      expect(result).toEqual(serialize(makeEvent()));
      expect(mockRedis.cacheEvent).toHaveBeenCalled();
    });

    it("should return null for non-published events to non-admins", async () => {
      mockRedis.getCachedEvent.mockResolvedValue(null);
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent({ status: "CANCELLED" }));

      expect(await service.getById("event-1")).toBeNull();
      expect(mockRedis.cacheEvent).not.toHaveBeenCalled();
      expect(await service.getById("event-1", true)).toEqual(
        serialize(makeEvent({ status: "CANCELLED" })),
      );
    });

    it("should return null when not found", async () => {
      mockRedis.getCachedEvent.mockResolvedValue(null);
      mockPrismaEvent.findUnique.mockResolvedValue(null);

      const result = await service.getById("non-existent");
      expect(result).toBeNull();
      expect(mockRedis.cacheEvent).not.toHaveBeenCalled();
    });
  });

  describe("create", () => {
    const validBody = {
      title: "New Event",
      description: "Desc",
      date: "2028-08-01T18:00:00Z",
      location: "Loc",
      totalTickets: 50,
      price: 25,
      categoryId: "cat-1",
      createdById: "admin-1",
    };

    beforeEach(() => {
      mockPrismaCategory.findUnique.mockResolvedValue({ id: "cat-1", isActive: true });
    });

    it("should create event and invalidate cache", async () => {
      const created = makeEvent({
        title: "New Event",
        totalTickets: 50,
        availableTickets: 50,
        price: 25,
      });
      mockPrismaEvent.create.mockResolvedValue(created);

      const result = await service.create(validBody);

      expect(result).toEqual(serialize(created));
      expect(mockPrismaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "DRAFT", categoryId: "cat-1" }),
        }),
      );
      expect(mockRedis.invalidateEventCache).toHaveBeenCalled();
    });

    it("should reject unknown categoryId with 404 and stable code", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue(null);

      await expect(service.create(validBody)).rejects.toMatchObject({
        statusCode: 404,
        code: "CATEGORY_INVALID",
      });
      expect(mockPrismaEvent.create).not.toHaveBeenCalled();
    });

    it("should reject inactive categoryId with 400 and stable code", async () => {
      mockPrismaCategory.findUnique.mockResolvedValue({ id: "cat-1", isActive: false });

      await expect(service.create(validBody)).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });
      expect(mockPrismaEvent.create).not.toHaveBeenCalled();
    });

    it("should reject publishing a past event with 409 and stable code", async () => {
      await expect(
        service.create({
          ...validBody,
          date: "2020-01-01T18:00:00Z",
          status: "PUBLISHED",
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: "EVENT_PUBLISH_PAST" });
      expect(mockPrismaEvent.create).not.toHaveBeenCalled();
    });
  });

  describe("update", () => {
    it("should update event and invalidate cache", async () => {
      const existing = makeEvent({ totalTickets: 100, availableTickets: 80 });
      mockPrismaEvent.findUnique.mockResolvedValue(existing);
      const updated = { ...existing, title: "Updated" };
      mockPrismaEvent.update.mockResolvedValue(updated);

      const result = await service.update("event-1", { title: "Updated" });
      expect(result).toEqual(serialize(updated));
      expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith("event-1");
    });

    it("should adjust availableTickets when totalTickets changes", async () => {
      const existing = makeEvent({ totalTickets: 100, availableTickets: 80 });
      mockPrismaEvent.findUnique.mockResolvedValue(existing);
      mockPrismaEvent.update.mockResolvedValue({
        ...existing,
        totalTickets: 120,
        availableTickets: 100,
      });

      await service.update("event-1", { totalTickets: 120 });
      expect(mockPrismaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ totalTickets: 120, availableTickets: 100 }),
        }),
      );
    });

    it("should return null when event not found", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(null);
      const result = await service.update("non-existent", { title: "Nope" });
      expect(result).toBeNull();
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should reject capacity reduction below sold tickets with 409 and stable code", async () => {
      const existing = makeEvent({ totalTickets: 100, availableTickets: 80 });
      mockPrismaEvent.findUnique.mockResolvedValue(existing);

      await expect(service.update("event-1", { totalTickets: 10 })).rejects.toMatchObject(
        {
          statusCode: 409,
          code: "EVENT_CAPACITY_BELOW_SOLD",
        },
      );
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should allow capacity reduction that stays above sold tickets", async () => {
      const existing = makeEvent({ totalTickets: 100, availableTickets: 80 });
      mockPrismaEvent.findUnique.mockResolvedValue(existing);
      mockPrismaEvent.update.mockResolvedValue({
        ...existing,
        totalTickets: 90,
        availableTickets: 70,
      });

      await service.update("event-1", { totalTickets: 90 });
      expect(mockPrismaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ totalTickets: 90, availableTickets: 70 }),
        }),
      );
    });

    it("should allow DRAFT→PUBLISHED for a future event", async () => {
      const existing = makeEvent({
        status: "DRAFT",
        date: new Date("2028-09-01T18:00:00Z"),
      });
      mockPrismaEvent.findUnique.mockResolvedValue(existing);
      mockPrismaEvent.update.mockResolvedValue({ ...existing, status: "PUBLISHED" });

      const result = await service.update("event-1", { status: "PUBLISHED" });
      expect(result?.status).toBe("PUBLISHED");
    });

    it("should reject PUBLISHED→DRAFT with 409 and stable code", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent({ status: "PUBLISHED" }));

      await expect(service.update("event-1", { status: "DRAFT" })).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should reject any transition from CANCELLED with 409", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent({ status: "CANCELLED" }));

      await expect(
        service.update("event-1", { status: "PUBLISHED" }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should reject publishing a past event with 409 and stable code", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(
        makeEvent({ status: "DRAFT", date: new Date("2020-01-01T18:00:00Z") }),
      );

      await expect(
        service.update("event-1", { status: "PUBLISHED" }),
      ).rejects.toMatchObject({ statusCode: 409, code: "EVENT_PUBLISH_PAST" });
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should reject update to unknown category with 404", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());
      mockPrismaCategory.findUnique.mockResolvedValue(null);

      await expect(
        service.update("event-1", { categoryId: "nope" }),
      ).rejects.toMatchObject({ statusCode: 404, code: "CATEGORY_INVALID" });
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });

    it("should reject update to inactive category with 400", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());
      mockPrismaCategory.findUnique.mockResolvedValue({ id: "cat-2", isActive: false });

      await expect(
        service.update("event-1", { categoryId: "cat-2" }),
      ).rejects.toMatchObject({ statusCode: 400, code: "CATEGORY_INVALID" });
      expect(mockPrismaEvent.update).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    it("should delete event and invalidate cache", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());
      mockPrismaBooking.count.mockResolvedValue(0);
      mockPrismaEvent.delete.mockResolvedValue(makeEvent());

      const result = await service.delete("event-1");
      expect(result).toBe(true);
      expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith("event-1");
    });

    it("should return false when not found", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(null);
      const result = await service.delete("non-existent");
      expect(result).toBe(false);
      expect(mockPrismaEvent.delete).not.toHaveBeenCalled();
    });

    it("should return 409 with stable code when event has bookings (pre-check)", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());
      mockPrismaBooking.count.mockResolvedValue(3);

      await expect(service.delete("event-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_HAS_BOOKINGS",
      });
      expect(mockPrismaEvent.delete).not.toHaveBeenCalled();
    });

    it("should map Prisma P2003 race on delete to 409 EVENT_HAS_BOOKINGS", async () => {
      mockPrismaEvent.findUnique.mockResolvedValue(makeEvent());
      mockPrismaBooking.count.mockResolvedValue(0);
      mockPrismaEvent.delete.mockRejectedValue({ code: "P2003" });

      await expect(service.delete("event-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_HAS_BOOKINGS",
      });
    });
  });
});
