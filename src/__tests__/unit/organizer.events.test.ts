import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventsService } from "../../modules/events/events.service.js";
import { BookingsService } from "../../modules/bookings/bookings.service.js";
import type {
  EventCreateData,
  EventListFilter,
  EventRecord,
  EventRepository,
  EventUpdateData,
} from "../../repositories/event.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type {
  AdminBookingFilter,
  AdminBookingWithRelations,
  BookingRepository,
  BookingWithEvent,
} from "../../repositories/booking.repository.js";
import type { PrismaTransactionClient } from "../../repositories/types.js";
import type { EventNotifier, ObserverEvent } from "../../observers/booking.observer.js";
import type { EventRequester } from "../../types/contracts.js";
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

function serialize(
  raw: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): EventResponse {
  return {
    id: raw["id"] as string,
    title: raw["title"] as string,
    description: raw["description"] as string,
    date: (raw["date"] as Date).toISOString(),
    location: raw["location"] as string,
    totalTickets: raw["totalTickets"] as number,
    availableTickets: raw["availableTickets"] as number,
    price: Number(raw["price"]),
    imageUrl: (raw["imageUrl"] as string | null) ?? null,
    status: raw["status"] as EventStatus,
    suspendReason: (raw["suspendReason"] as string | null) ?? null,
    organizerId: (raw["organizerId"] as string | null) ?? null,
    category: { id: "cat-music", name: "Музика", slug: "music" },
    createdBy: { id: "admin-1", name: "Admin" },
    createdAt: new Date("2026-01-01T00:00:00Z").toISOString(),
    soldTickets: 0,
    occupancy: 0,
    ...overrides,
  };
}

class FakeEventRepository implements EventRepository {
  raws = new Map<string, Record<string, unknown>>();
  createCalls: EventCreateData[] = [];
  updateCalls: Array<{
    id: string;
    data: EventUpdateData;
    current: { totalTickets: number; availableTickets: number };
  }> = [];

  async list(_filter: EventListFilter) {
    return {
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    };
  }

  async getById(id: string, isAdmin = false, requesterId?: string) {
    const raw = this.raws.get(id);
    if (!raw) return null;
    if (!isAdmin && raw["status"] !== "PUBLISHED") {
      if (
        requesterId === undefined ||
        raw["organizerId"] === null ||
        raw["organizerId"] !== requesterId
      ) {
        return null;
      }
    }
    return serialize(raw);
  }

  async findRawById(id: string) {
    return (this.raws.get(id) ?? null) as unknown as EventRecord | null;
  }

  async create(data: EventCreateData) {
    this.createCalls.push(data);
    const raw = {
      id: "event-new",
      ...data,
      price: data.price,
    } as unknown as Record<string, unknown>;
    this.raws.set("event-new", raw);
    return serialize(raw);
  }

  async update(
    id: string,
    data: EventUpdateData,
    current: { totalTickets: number; availableTickets: number },
  ) {
    this.updateCalls.push({ id, data, current });
    const raw = this.raws.get(id);
    if (!raw) throw new Error("missing raw in fake");
    Object.assign(raw, data);
    return serialize(raw);
  }

  async delete(id: string): Promise<void> {
    this.raws.delete(id);
  }

  async countBookings(_eventId: string): Promise<number> {
    return 0;
  }

  async listEligible(): Promise<EventResponse[]> {
    return [];
  }
}

class FakeCategoryRepository implements CategoryRepository {
  async list(_isAdmin = false): Promise<CategoryResponse[]> {
    return [];
  }

  async findById(_id: string) {
    return {
      id: "cat-music",
      name: "Музика",
      slug: "music",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  async findByIdOrSlug(_raw: string) {
    return null;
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

function makeRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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
    suspendReason: null,
    organizerId: null,
    categoryId: "cat-music",
    createdById: "admin-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

const ORGANIZER: EventRequester = { userId: "org-1", role: "ORGANIZER" };
const ADMIN: EventRequester = { userId: "admin-1", role: "ADMIN" };

describe("EventsService — organizer ownership and suspension", () => {
  let service: EventsService;
  let events: FakeEventRepository;
  let categories: FakeCategoryRepository;
  let observer: RecordingObserver;

  const validBody = {
    title: "New Event",
    description: "Desc",
    date: "2028-08-01T18:00:00Z",
    location: "Loc",
    totalTickets: 50,
    price: 25,
    categoryId: "cat-music",
    createdById: "org-1",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    events = new FakeEventRepository();
    categories = new FakeCategoryRepository();
    observer = new RecordingObserver();
    service = new EventsService(events, categories, observer);
  });

  describe("create", () => {
    it("should set organizerId=self for ORGANIZER creators", async () => {
      await service.create(validBody, ORGANIZER);

      expect(events.createCalls[0]).toMatchObject({ organizerId: "org-1" });
    });

    it("should keep organizerId NULL for ADMIN creators (platform events)", async () => {
      await service.create(validBody, ADMIN);

      expect(events.createCalls[0]).toMatchObject({ organizerId: null });
    });

    it("should reject an organizer creating a SUSPENDED event with 409", async () => {
      await expect(
        service.create({ ...validBody, status: "SUSPENDED" }, ORGANIZER),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(events.createCalls).toHaveLength(0);
    });
  });

  describe("ownership", () => {
    it("should let an organizer update their own event", async () => {
      events.raws.set("event-1", makeRaw({ organizerId: "org-1", status: "DRAFT" }));

      const result = await service.update("event-1", { title: "Mine" }, ORGANIZER);

      expect(result?.title).toBe("Mine");
    });

    it("should reject an organizer touching a foreign event with 403", async () => {
      events.raws.set("event-1", makeRaw({ organizerId: "other-org" }));

      await expect(
        service.update("event-1", { title: "Hijack" }, ORGANIZER),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "EVENT_ORGANIZER_FORBIDDEN",
      });
      expect(events.updateCalls).toHaveLength(0);
    });

    it("should reject an organizer touching a platform event with 403", async () => {
      events.raws.set("event-1", makeRaw({ organizerId: null }));

      await expect(
        service.update("event-1", { title: "Hijack" }, ORGANIZER),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "EVENT_ORGANIZER_FORBIDDEN",
      });
    });

    it("should reject an organizer deleting a foreign event with 403", async () => {
      events.raws.set("event-1", makeRaw({ organizerId: "other-org" }));

      await expect(service.delete("event-1", ORGANIZER)).rejects.toMatchObject({
        statusCode: 403,
        code: "EVENT_ORGANIZER_FORBIDDEN",
      });
      expect(events.raws.has("event-1")).toBe(true);
    });

    it("should let an admin update and delete any event", async () => {
      events.raws.set("event-1", makeRaw({ organizerId: "other-org" }));

      const updated = await service.update("event-1", { title: "Admin edit" }, ADMIN);
      expect(updated?.title).toBe("Admin edit");
      expect(await service.delete("event-1", ADMIN)).toBe(true);
    });
  });

  describe("suspend", () => {
    it("should suspend a PUBLISHED event with the given reason", async () => {
      events.raws.set("event-1", makeRaw({ status: "PUBLISHED" }));

      const result = await service.suspend("event-1", "Порушення правил");

      expect(result).toMatchObject({
        status: "SUSPENDED",
        suspendReason: "Порушення правил",
      });
      expect(observer.events).toEqual([{ type: "event.mutated", eventId: "event-1" }]);
    });

    it("should suspend a DRAFT event as well (any non-CANCELLED)", async () => {
      events.raws.set("event-1", makeRaw({ status: "DRAFT" }));

      const result = await service.suspend("event-1", "Перевірка");
      expect(result?.status).toBe("SUSPENDED");
    });

    it("should reject suspending a CANCELLED event with 409", async () => {
      events.raws.set("event-1", makeRaw({ status: "CANCELLED" }));

      await expect(service.suspend("event-1", "reason")).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
    });

    it("should return null for a missing event", async () => {
      expect(await service.suspend("nope", "reason")).toBeNull();
    });
  });

  describe("suspended transitions", () => {
    it("should auto-transition to DRAFT on organizer content edits and clear the reason", async () => {
      events.raws.set(
        "event-1",
        makeRaw({ status: "SUSPENDED", suspendReason: "review", organizerId: "org-1" }),
      );

      const result = await service.update("event-1", { title: "Fixed" }, ORGANIZER);

      expect(result).toMatchObject({ status: "DRAFT", suspendReason: null });
    });

    it("should reject an organizer publishing a SUSPENDED event with 409", async () => {
      events.raws.set(
        "event-1",
        makeRaw({ status: "SUSPENDED", suspendReason: "review", organizerId: "org-1" }),
      );

      await expect(
        service.update("event-1", { status: "PUBLISHED" }, ORGANIZER),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_STATUS_TRANSITION_INVALID",
      });
      expect(events.updateCalls).toHaveLength(0);
    });

    it("should let an admin restore SUSPENDED→PUBLISHED and clear the reason", async () => {
      events.raws.set(
        "event-1",
        makeRaw({ status: "SUSPENDED", suspendReason: "review", organizerId: "org-1" }),
      );

      const result = await service.update("event-1", { status: "PUBLISHED" }, ADMIN);

      expect(result).toMatchObject({ status: "PUBLISHED", suspendReason: null });
    });

    it("should let an admin move SUSPENDED→DRAFT", async () => {
      events.raws.set("event-1", makeRaw({ status: "SUSPENDED", organizerId: null }));

      const result = await service.update("event-1", { status: "DRAFT" }, ADMIN);

      expect(result?.status).toBe("DRAFT");
    });

    it("should let an owner cancel their own PUBLISHED event", async () => {
      events.raws.set("event-1", makeRaw({ status: "PUBLISHED", organizerId: "org-1" }));

      const result = await service.update("event-1", { status: "CANCELLED" }, ORGANIZER);

      expect(result?.status).toBe("CANCELLED");
    });
  });
});

const mockTx = {
  $queryRawUnsafe: vi.fn(),
  booking: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  event: { update: vi.fn() },
};

class FakeBookingRepository implements BookingRepository {
  async transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    return fn(mockTx as unknown as PrismaTransactionClient);
  }

  async findByUserPage(): Promise<BookingWithEvent[]> {
    return [];
  }

  async countByUser(): Promise<number> {
    return 0;
  }

  async findByIdDetailed(): Promise<BookingWithEvent | null> {
    return null;
  }

  async findConfirmedByUser(): Promise<
    Array<{ eventId: string; categoryId: string; title: string; description: string }>
  > {
    return [];
  }

  async findAdminPage(): Promise<AdminBookingWithRelations[]> {
    return [];
  }

  async countAdmin(_filter: AdminBookingFilter): Promise<number> {
    return 0;
  }
}

describe("BookingsService — suspended events are unbookable", () => {
  let service: BookingsService;
  let observer: RecordingObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    observer = new RecordingObserver();
    service = new BookingsService(new FakeBookingRepository(), observer);
  });

  it("should reject booking a SUSPENDED event with 409 and stable code", async () => {
    mockTx.$queryRawUnsafe.mockResolvedValue([
      {
        id: "event-1",
        availableTickets: 100,
        price: "50.00",
        date: new Date("2030-06-01T18:00:00Z"),
        status: "SUSPENDED",
      },
    ]);
    mockTx.booking.findUnique.mockResolvedValue(null);

    await expect(service.create("user-1", "event-1", 2)).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_SUSPENDED",
    });
    expect(mockTx.booking.create).not.toHaveBeenCalled();
    expect(mockTx.event.update).not.toHaveBeenCalled();
    expect(observer.events).toHaveLength(0);
  });
});
