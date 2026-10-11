import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventsService } from "../../modules/events/events.service.js";
import type {
  EventCreateData,
  EventListFilter,
  EventRecord,
  EventRepository,
  EventUpdateData,
} from "../../repositories/event.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventNotifier, ObserverEvent } from "../../observers/booking.observer.js";
import type {
  CategoryResponse,
  EventResponse,
  EventStatus,
} from "../../types/responses.js";

class RecordingObserver implements EventNotifier {
  events: ObserverEvent[] = [];

  async notify(event: ObserverEvent): Promise<void> {
    this.events.push(event);
  }
}

class FakeEventRepository implements EventRepository {
  listCalls: EventListFilter[] = [];
  listResult: {
    data: EventResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } = {
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  };
  getByIdCalls: Array<{ id: string; isAdmin?: boolean }> = [];
  getByIdResult: EventResponse | null = null;
  rawById = new Map<string, EventRecord>();
  createCalls: EventCreateData[] = [];
  createResult!: EventResponse;
  updateCalls: Array<{
    id: string;
    data: EventUpdateData;
    current: { totalTickets: number; availableTickets: number };
  }> = [];
  updateResult!: EventResponse;
  deleteCalls: string[] = [];
  deleteError: unknown = null;
  countBookingsCalls: string[] = [];
  bookingCount = 0;

  async list(filter: EventListFilter) {
    this.listCalls.push(filter);
    return this.listResult;
  }

  async getById(id: string, isAdmin = false) {
    this.getByIdCalls.push({ id, isAdmin });
    return this.getByIdResult;
  }

  async findRawById(id: string) {
    return this.rawById.get(id) ?? null;
  }

  async create(data: EventCreateData) {
    this.createCalls.push(data);
    return this.createResult;
  }

  async update(
    id: string,
    data: EventUpdateData,
    current: { totalTickets: number; availableTickets: number },
  ) {
    this.updateCalls.push({ id, data, current });
    return this.updateResult;
  }

  async delete(id: string): Promise<void> {
    this.deleteCalls.push(id);
    if (this.deleteError) throw this.deleteError;
  }

  async countBookings(eventId: string): Promise<number> {
    this.countBookingsCalls.push(eventId);
    return this.bookingCount;
  }

  async listEligible(): Promise<EventResponse[]> {
    return [];
  }
}

class FakeCategoryRepository implements CategoryRepository {
  byId = new Map<string, { id: string; isActive: boolean }>();
  bySlugOrId = new Map<string, { id: string; isActive: boolean }>();
  findByIdCalls: string[] = [];
  findByIdOrSlugCalls: string[] = [];

  async list(_isAdmin = false): Promise<CategoryResponse[]> {
    return [];
  }

  async findById(id: string) {
    this.findByIdCalls.push(id);
    const found = this.byId.get(id);
    if (!found) return null;
    return {
      id: found.id,
      name: "Category",
      slug: "category",
      isActive: found.isActive,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  async findByIdOrSlug(raw: string) {
    this.findByIdOrSlugCalls.push(raw);
    return this.bySlugOrId.get(raw) ?? null;
  }

  async create(data: { name: string; slug: string }): Promise<CategoryResponse> {
    const now = new Date().toISOString();
    return {
      id: "cat-new",
      name: data.name,
      slug: data.slug,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
  }

  async update(
    id: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<CategoryResponse> {
    const now = new Date().toISOString();
    return {
      id,
      name: data.name ?? "Category",
      slug: "category",
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
  }

  async delete(_id: string): Promise<void> {}

  async countEvents(_categoryId: string): Promise<number> {
    return 0;
  }

  async countInterests(_categoryId: string): Promise<number> {
    return 0;
  }
}

function makeRawEvent(overrides: Record<string, unknown> = {}): EventRecord {
  return {
    id: "event-1",
    title: "Test Event",
    description: "Description",
    date: new Date("2028-06-01T18:00:00Z"),
    location: "Location",
    totalTickets: 100,
    availableTickets: 100,
    price: 50 as unknown as EventRecord["price"],
    imageUrl: null,
    status: "PUBLISHED" as EventStatus,
    categoryId: "cat-music",
    createdById: "admin-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  } as EventRecord;
}

function makeResponse(overrides: Record<string, unknown> = {}): EventResponse {
  return {
    id: "event-1",
    title: "Test Event",
    description: "Description",
    date: new Date("2028-06-01T18:00:00Z").toISOString(),
    location: "Location",
    totalTickets: 100,
    availableTickets: 100,
    price: 50,
    imageUrl: null,
    status: "PUBLISHED",
    category: { id: "cat-music", name: "Музика", slug: "music" },
    createdBy: { id: "admin-1", name: "Admin" },
    createdAt: new Date("2026-01-01T00:00:00Z").toISOString(),
    soldTickets: 0,
    occupancy: 0,
    ...overrides,
  } as EventResponse;
}

describe("EventsService", () => {
  let service: EventsService;
  let events: FakeEventRepository;
  let categories: FakeCategoryRepository;
  let observer: RecordingObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    events = new FakeEventRepository();
    categories = new FakeCategoryRepository();
    observer = new RecordingObserver();
    service = new EventsService(events, categories, observer);
  });

  describe("list", () => {
    const params = { page: 1, limit: 10 };

    it("should delegate to the repository with public defaults", async () => {
      events.listResult = {
        data: [makeResponse()],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };

      const result = await service.list(params);
      expect(result).toEqual(events.listResult);
      expect(events.listCalls).toEqual([
        { ...params, categoryId: undefined, isAdmin: false },
      ]);
    });

    it("should restrict public listing to non-admin scope", async () => {
      await service.list(params);
      expect(events.listCalls[0]).toMatchObject({ isAdmin: false });
      expect(events.listCalls[0]).not.toHaveProperty("status");
    });

    it("should let admins filter by status", async () => {
      await service.list({ ...params, isAdmin: true, status: "DRAFT" });
      expect(events.listCalls[0]).toMatchObject({ isAdmin: true, status: "DRAFT" });
    });

    it("should pass the organizer identity through for owner-scoped listing", async () => {
      await service.list({
        ...params,
        requester: { userId: "org-1", role: "ORGANIZER" as const },
      });
      expect(events.listCalls[0]).toMatchObject({
        isAdmin: false,
        requesterId: "org-1",
        requesterRole: "ORGANIZER",
      });
    });

    it("should not set an owner scope for admin or user requesters", async () => {
      await service.list({
        ...params,
        isAdmin: true,
        requester: { userId: "admin-1", role: "ADMIN" as const },
      });
      expect(events.listCalls[0]).not.toHaveProperty("requesterId");

      await service.list({
        ...params,
        requester: { userId: "user-1", role: "USER" as const },
      });
      expect(events.listCalls[1]).not.toHaveProperty("requesterId");
    });

    it("should pass search and pagination through", async () => {
      await service.list({ ...params, search: "Test" });
      expect(events.listCalls[0]).toMatchObject({ search: "Test", page: 1, limit: 10 });
    });

    it("should pass the date range through", async () => {
      await service.list({
        page: 1,
        limit: 10,
        isAdmin: true,
        dateFrom: "2028-06-01T00:00:00Z",
        dateTo: "2028-07-01T00:00:00Z",
      });
      expect(events.listCalls[0]).toMatchObject({
        dateFrom: "2028-06-01T00:00:00Z",
        dateTo: "2028-07-01T00:00:00Z",
      });
    });

    it("should resolve category slug to categoryId", async () => {
      categories.bySlugOrId.set("music", { id: "cat-1", isActive: true });

      await service.list({ ...params, category: "music" });
      expect(categories.findByIdOrSlugCalls).toEqual(["music"]);
      expect(events.listCalls[0]).toMatchObject({ categoryId: "cat-1" });
    });

    it("should reject unknown category filter with 400 and stable code", async () => {
      await expect(service.list({ ...params, category: "nope" })).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });
      expect(events.listCalls).toHaveLength(0);
    });

    it("should reject inactive category filter for non-admins but allow it for admins", async () => {
      categories.bySlugOrId.set("music", { id: "cat-1", isActive: false });

      await expect(service.list({ ...params, category: "music" })).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });
      expect(events.listCalls).toHaveLength(0);

      const result = await service.list({
        ...params,
        category: "music",
        isAdmin: true,
      });
      expect(result.pagination.total).toBe(0);
      expect(events.listCalls[0]).toMatchObject({ categoryId: "cat-1", isAdmin: true });
    });

    it("should pass price range through to the repository", async () => {
      await service.list({ ...params, minPrice: 10, maxPrice: 100 });
      expect(events.listCalls[0]).toMatchObject({ minPrice: 10, maxPrice: 100 });
    });

    it("should pass availability filter through", async () => {
      await service.list({ ...params, availability: "available" });
      expect(events.listCalls[0]).toMatchObject({ availability: "available" });

      await service.list({ ...params, availability: "sold-out" });
      expect(events.listCalls[1]).toMatchObject({ availability: "sold-out" });
    });

    it("should pass sort and order through", async () => {
      await service.list({ ...params, sort: "price", order: "desc" });
      expect(events.listCalls[0]).toMatchObject({ sort: "price", order: "desc" });

      await service.list({ ...params, sort: "popularity", order: "desc" });
      expect(events.listCalls[1]).toMatchObject({ sort: "popularity", order: "desc" });

      await service.list({ ...params, sort: "availability", order: "asc" });
      expect(events.listCalls[2]).toMatchObject({ sort: "availability", order: "asc" });
    });

    it("should pass a combined discovery query through", async () => {
      await service.list({
        page: 2,
        limit: 5,
        search: "concert",
        dateFrom: "2028-01-01T00:00:00Z",
        dateTo: "2028-12-31T00:00:00Z",
        minPrice: 0,
        maxPrice: 200,
        availability: "available",
        sort: "popularity",
        order: "desc",
      });
      expect(events.listCalls[0]).toMatchObject({
        page: 2,
        limit: 5,
        search: "concert",
        dateFrom: "2028-01-01T00:00:00Z",
        dateTo: "2028-12-31T00:00:00Z",
        minPrice: 0,
        maxPrice: 200,
        availability: "available",
        sort: "popularity",
        order: "desc",
        isAdmin: false,
      });
    });
  });

  describe("getById", () => {
    it("should return the repository result", async () => {
      events.getByIdResult = makeResponse();

      const result = await service.getById("event-1");
      expect(result).toEqual(makeResponse());
      expect(events.getByIdCalls).toEqual([{ id: "event-1", isAdmin: false }]);
    });

    it("should pass the admin flag through", async () => {
      events.getByIdResult = makeResponse({ status: "DRAFT" });

      const result = await service.getById("event-1", true);
      expect(result?.status).toBe("DRAFT");
      expect(events.getByIdCalls).toEqual([{ id: "event-1", isAdmin: true }]);
    });

    it("should return null when not found", async () => {
      events.getByIdResult = null;
      expect(await service.getById("non-existent")).toBeNull();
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
      categories.byId.set("cat-1", { id: "cat-1", isActive: true });
      events.createResult = makeResponse({
        title: "New Event",
        totalTickets: 50,
        availableTickets: 50,
        price: 25,
      });
    });

    it("should create event and notify the observer", async () => {
      const result = await service.create(validBody);

      expect(result).toEqual(events.createResult);
      expect(events.createCalls).toHaveLength(1);
      expect(events.createCalls[0]).toMatchObject({
        title: "New Event",
        totalTickets: 50,
        availableTickets: 50,
        price: 25,
        status: "DRAFT",
        categoryId: "cat-1",
        createdById: "admin-1",
      });
      expect(events.createCalls[0]?.date).toEqual(new Date("2028-08-01T18:00:00Z"));
      expect(observer.events).toEqual([{ type: "event.mutated" }]);
    });

    it("should reject unknown categoryId with 404 and stable code", async () => {
      categories.byId.clear();

      await expect(service.create(validBody)).rejects.toMatchObject({
        statusCode: 404,
        code: "CATEGORY_INVALID",
      });
      expect(events.createCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should reject inactive categoryId with 400 and stable code", async () => {
      categories.byId.set("cat-1", { id: "cat-1", isActive: false });

      await expect(service.create(validBody)).rejects.toMatchObject({
        statusCode: 400,
        code: "CATEGORY_INVALID",
      });
      expect(events.createCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should reject publishing a past event with 409 and stable code", async () => {
      await expect(
        service.create({
          ...validBody,
          date: "2020-01-01T18:00:00Z",
          status: "PUBLISHED",
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: "EVENT_PUBLISH_PAST" });
      expect(events.createCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });
  });

  describe("update", () => {
    it("should update event and notify the observer", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ totalTickets: 100, availableTickets: 80 }),
      );
      events.updateResult = makeResponse({ title: "Updated" });

      const result = await service.update("event-1", { title: "Updated" });
      expect(result).toEqual(events.updateResult);
      expect(events.updateCalls[0]).toMatchObject({
        id: "event-1",
        data: { title: "Updated" },
        current: { totalTickets: 100, availableTickets: 80 },
      });
      expect(observer.events).toEqual([{ type: "event.mutated", eventId: "event-1" }]);
    });

    it("should forward capacity changes with current totals for the diff", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ totalTickets: 100, availableTickets: 80 }),
      );
      events.updateResult = makeResponse({ totalTickets: 120, availableTickets: 100 });

      await service.update("event-1", { totalTickets: 120 });
      expect(events.updateCalls[0]).toMatchObject({
        id: "event-1",
        data: { totalTickets: 120 },
        current: { totalTickets: 100, availableTickets: 80 },
      });
      expect(observer.events).toHaveLength(1);
    });

    it("should return null when event not found", async () => {
      const result = await service.update("non-existent", { title: "Nope" });
      expect(result).toBeNull();
      expect(events.updateCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should reject capacity reduction below sold tickets with 409 and stable code", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ totalTickets: 100, availableTickets: 80 }),
      );

      await expect(service.update("event-1", { totalTickets: 10 })).rejects.toMatchObject(
        {
          statusCode: 409,
          code: "EVENT_CAPACITY_BELOW_SOLD",
        },
      );
      expect(events.updateCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should allow capacity reduction that stays above sold tickets", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ totalTickets: 100, availableTickets: 80 }),
      );
      events.updateResult = makeResponse({ totalTickets: 90, availableTickets: 70 });

      await service.update("event-1", { totalTickets: 90 });
      expect(events.updateCalls[0]).toMatchObject({
        data: { totalTickets: 90 },
        current: { totalTickets: 100, availableTickets: 80 },
      });
    });

    it("should allow DRAFT→PUBLISHED for a future event", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ status: "DRAFT", date: new Date("2028-09-01T18:00:00Z") }),
      );
      events.updateResult = makeResponse({ status: "PUBLISHED" });

      const result = await service.update("event-1", { status: "PUBLISHED" });
      expect(result?.status).toBe("PUBLISHED");
      expect(events.updateCalls[0]?.data).toMatchObject({ status: "PUBLISHED" });
    });

    it("should reject PUBLISHED→DRAFT with 409 and stable code", async () => {
      events.rawById.set("event-1", makeRawEvent({ status: "PUBLISHED" }));

      await expect(service.update("event-1", { status: "DRAFT" })).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(events.updateCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should reject any transition from CANCELLED with 409", async () => {
      events.rawById.set("event-1", makeRawEvent({ status: "CANCELLED" }));

      await expect(
        service.update("event-1", { status: "PUBLISHED" }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(events.updateCalls).toHaveLength(0);
    });

    it("should reject publishing a past event with 409 and stable code", async () => {
      events.rawById.set(
        "event-1",
        makeRawEvent({ status: "DRAFT", date: new Date("2020-01-01T18:00:00Z") }),
      );

      await expect(
        service.update("event-1", { status: "PUBLISHED" }),
      ).rejects.toMatchObject({ statusCode: 409, code: "EVENT_PUBLISH_PAST" });
      expect(events.updateCalls).toHaveLength(0);
    });

    it("should reject update to unknown category with 404", async () => {
      events.rawById.set("event-1", makeRawEvent());

      await expect(
        service.update("event-1", { categoryId: "nope" }),
      ).rejects.toMatchObject({ statusCode: 404, code: "CATEGORY_INVALID" });
      expect(events.updateCalls).toHaveLength(0);
    });

    it("should reject update to inactive category with 400", async () => {
      events.rawById.set("event-1", makeRawEvent());
      categories.byId.set("cat-2", { id: "cat-2", isActive: false });

      await expect(
        service.update("event-1", { categoryId: "cat-2" }),
      ).rejects.toMatchObject({ statusCode: 400, code: "CATEGORY_INVALID" });
      expect(events.updateCalls).toHaveLength(0);
    });
  });

  describe("delete", () => {
    it("should delete event and notify the observer", async () => {
      events.rawById.set("event-1", makeRawEvent());
      events.bookingCount = 0;

      const result = await service.delete("event-1");
      expect(result).toBe(true);
      expect(events.deleteCalls).toEqual(["event-1"]);
      expect(observer.events).toEqual([{ type: "event.mutated", eventId: "event-1" }]);
    });

    it("should return false when not found", async () => {
      const result = await service.delete("non-existent");
      expect(result).toBe(false);
      expect(events.deleteCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should return 409 with stable code when event has bookings (pre-check)", async () => {
      events.rawById.set("event-1", makeRawEvent());
      events.bookingCount = 3;

      await expect(service.delete("event-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_HAS_BOOKINGS",
      });
      expect(events.deleteCalls).toHaveLength(0);
      expect(observer.events).toHaveLength(0);
    });

    it("should map Prisma P2003 race on delete to 409 EVENT_HAS_BOOKINGS", async () => {
      events.rawById.set("event-1", makeRawEvent());
      events.bookingCount = 0;
      events.deleteError = { code: "P2003" };

      await expect(service.delete("event-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_HAS_BOOKINGS",
      });
    });
  });
});
