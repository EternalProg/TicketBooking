import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  bookingGroupBy: vi.fn(),
  getCachedEventList: vi.fn(),
  cacheEventList: vi.fn(),
  getCachedEvent: vi.fn(),
  cacheEvent: vi.fn(),
  eventUpdate: vi.fn(),
  bookingUpdateMany: vi.fn(),
}));

const {
  findMany,
  count,
  bookingGroupBy,
  getCachedEventList,
  cacheEventList,
  getCachedEvent,
  cacheEvent,
} = mocks;

vi.mock("../../../src/lib/prisma.js", () => ({
  prisma: {
    event: { findMany: mocks.findMany, count: mocks.count, update: mocks.eventUpdate },
    booking: { groupBy: mocks.bookingGroupBy },
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({
        event: { update: mocks.eventUpdate },
        booking: { updateMany: mocks.bookingUpdateMany },
      }),
  },
}));

vi.mock("../../../src/lib/redis.js", () => ({
  getCachedEventList: mocks.getCachedEventList,
  cacheEventList: mocks.cacheEventList,
  getCachedEvent: mocks.getCachedEvent,
  cacheEvent: mocks.cacheEvent,
}));

import { PrismaEventRepository } from "../../repositories/event.repository.js";
import type { EventListFilter } from "../../repositories/event.repository.js";

function makeEvent(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Event ${id}`,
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

describe("PrismaEventRepository.list — discovery query mapping", () => {
  let repository: PrismaEventRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    getCachedEventList.mockResolvedValue(null);
    cacheEventList.mockResolvedValue(undefined);
    getCachedEvent.mockResolvedValue(null);
    cacheEvent.mockResolvedValue(undefined);
    findMany.mockResolvedValue([makeEvent("e1"), makeEvent("e2", { price: 120 })]);
    count.mockResolvedValue(2);
    bookingGroupBy.mockResolvedValue([
      { eventId: "e1", _sum: { quantity: 3 } },
      { eventId: "e2", _sum: { quantity: null } },
    ]);
    repository = new PrismaEventRepository();
  });

  it("should default to date asc ordering and attach confirmed sold counts", async () => {
    const result = await repository.list({ page: 1, limit: 10 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { date: "asc" } }),
    );
    expect(bookingGroupBy).toHaveBeenCalledTimes(1);
    expect(bookingGroupBy).toHaveBeenCalledWith({
      by: ["eventId"],
      where: { eventId: { in: ["e1", "e2"] }, status: "CONFIRMED" },
      _sum: { quantity: true },
    });
    expect(result.data[0]).toMatchObject({ soldTickets: 3, occupancy: 0.03 });
    expect(result.data[1]).toMatchObject({ soldTickets: 0, occupancy: 0 });
  });

  it("should map minPrice/maxPrice to a Decimal gte/lte filter", async () => {
    await repository.list({ page: 1, limit: 10, minPrice: 10, maxPrice: 100 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ price: { gte: 10, lte: 100 } }),
      }),
    );
  });

  it("should map availability=available to availableTickets gt 0", async () => {
    await repository.list({ page: 1, limit: 10, availability: "available" });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ availableTickets: { gt: 0 } }),
      }),
    );
  });

  it("should map availability=sold-out to availableTickets equals 0", async () => {
    await repository.list({ page: 1, limit: 10, availability: "sold-out" });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ availableTickets: { equals: 0 } }),
      }),
    );
  });

  it("should map sort=price with both order directions", async () => {
    await repository.list({ page: 1, limit: 10, sort: "price", order: "asc" });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { price: "asc" } }),
    );

    await repository.list({ page: 1, limit: 10, sort: "price", order: "desc" });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { price: "desc" } }),
    );
  });

  it("should map sort=popularity to booking relation-count ordering", async () => {
    await repository.list({ page: 1, limit: 10, sort: "popularity", order: "desc" });

    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { bookings: { _count: "desc" } } }),
    );
  });

  it("should map sort=availability to availableTickets ordering", async () => {
    await repository.list({ page: 1, limit: 10, sort: "availability", order: "asc" });

    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { availableTickets: "asc" } }),
    );
  });

  it("should map sort=date desc explicitly", async () => {
    await repository.list({ page: 1, limit: 10, sort: "date", order: "desc" });

    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { date: "desc" } }),
    );
  });

  it("should include all discovery params in the cache key", async () => {
    const filter: EventListFilter = {
      page: 2,
      limit: 5,
      minPrice: 10,
      maxPrice: 100,
      availability: "available",
      sort: "popularity",
      order: "desc",
    };

    await repository.list(filter);

    const cacheKey = getCachedEventList.mock.calls[0]![0] as Record<string, unknown>;
    expect(cacheKey).toMatchObject({
      page: 2,
      limit: 5,
      minPrice: 10,
      maxPrice: 100,
      availability: "available",
      sort: "popularity",
      order: "desc",
      isAdmin: false,
    });
    expect(cacheEventList).toHaveBeenCalledWith(cacheKey, expect.anything());
  });

  it("should skip the groupBy when the page is empty", async () => {
    findMany.mockResolvedValue([]);

    const result = await repository.list({ page: 1, limit: 10 });

    expect(bookingGroupBy).not.toHaveBeenCalled();
    expect(result.data).toEqual([]);
  });

  it("should scope ORGANIZER listing to owned rows without forced PUBLISHED or future-only", async () => {
    await repository.list({
      page: 1,
      limit: 10,
      requesterId: "org-1",
      requesterRole: "ORGANIZER",
    });

    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizerId: "org-1" }),
      }),
    );
    const where = findMany.mock.calls[0]![0].where as Record<string, unknown>;
    expect(where["status"]).toBeUndefined();
    expect(where["date"]).toBeUndefined();
  });

  it("should apply ?status= within owned rows and include the owner id in the cache key", async () => {
    await repository.list({
      page: 1,
      limit: 10,
      status: "DRAFT",
      requesterId: "org-1",
      requesterRole: "ORGANIZER",
    });

    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizerId: "org-1", status: "DRAFT" }),
      }),
    );
    const cacheKey = getCachedEventList.mock.calls[0]![0] as Record<string, unknown>;
    expect(cacheKey).toMatchObject({
      requesterId: "org-1",
      requesterRole: "ORGANIZER",
      status: "DRAFT",
    });
    expect(cacheEventList).toHaveBeenCalledWith(cacheKey, expect.anything());
  });

  it("should use distinct cache keys per organizer (no cross-owner poisoning)", async () => {
    await repository.list({
      page: 1,
      limit: 10,
      requesterId: "org-1",
      requesterRole: "ORGANIZER",
    });
    const keyA = getCachedEventList.mock.calls[0]![0] as Record<string, unknown>;

    await repository.list({
      page: 1,
      limit: 10,
      requesterId: "org-2",
      requesterRole: "ORGANIZER",
    });
    const keyB = getCachedEventList.mock.calls[1]![0] as Record<string, unknown>;

    expect(keyA).toMatchObject({ requesterId: "org-1" });
    expect(keyB).toMatchObject({ requesterId: "org-2" });
    expect(keyA).not.toEqual(keyB);
  });
});

describe("PrismaEventRepository.update — cancellation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.bookingGroupBy.mockResolvedValue([]);
    mocks.eventUpdate.mockResolvedValue(makeEvent("e1", { status: "CANCELLED" }));
    mocks.bookingUpdateMany.mockResolvedValue({ count: 2 });
  });

  it("cancels confirmed bookings and restores capacity in one transaction", async () => {
    const repository = new PrismaEventRepository();
    await repository.update(
      "e1",
      { status: "CANCELLED" },
      { totalTickets: 100, availableTickets: 97 },
    );

    expect(mocks.bookingUpdateMany).toHaveBeenCalledWith({
      where: { eventId: "e1", status: "CONFIRMED" },
      data: { status: "CANCELLED" },
    });
    expect(mocks.eventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "e1" },
        data: expect.objectContaining({ status: "CANCELLED", availableTickets: 100 }),
      }),
    );
  });

  it("does not touch bookings for other status changes", async () => {
    const repository = new PrismaEventRepository();
    await repository.update(
      "e1",
      { status: "PUBLISHED" },
      { totalTickets: 100, availableTickets: 97 },
    );

    expect(mocks.bookingUpdateMany).not.toHaveBeenCalled();
    expect(mocks.eventUpdate).toHaveBeenCalledTimes(1);
  });
});
