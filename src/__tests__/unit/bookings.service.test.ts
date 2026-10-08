import { describe, it, expect, vi, beforeEach } from "vitest";
import { BookingsService } from "../../modules/bookings/bookings.service.js";
import type {
  AdminBookingFilter,
  AdminBookingWithRelations,
  BookingRepository,
  BookingWithEvent,
} from "../../repositories/booking.repository.js";
import type { PrismaTransactionClient } from "../../repositories/types.js";
import type { EventNotifier, ObserverEvent } from "../../observers/booking.observer.js";

class RecordingObserver implements EventNotifier {
  events: ObserverEvent[] = [];

  async notify(event: ObserverEvent): Promise<void> {
    this.events.push(event);
  }
}

const mockTx = {
  $queryRawUnsafe: vi.fn(),
  booking: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  event: { update: vi.fn() },
};

class FakeBookingRepository implements BookingRepository {
  transactionCalls = 0;
  findByUserPageCalls: Array<{ userId: string; skip: number; take: number }> = [];
  findByUserPageResult: BookingWithEvent[] = [];
  countByUserCalls: string[] = [];
  countByUserResult = 0;
  findByIdDetailedCalls: string[] = [];
  findByIdDetailedResult: BookingWithEvent | null = null;
  findAdminPageCalls: Array<{ filter: AdminBookingFilter; skip: number; take: number }> =
    [];
  findAdminPageResult: AdminBookingWithRelations[] = [];
  countAdminCalls: AdminBookingFilter[] = [];
  countAdminResult = 0;

  async transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    this.transactionCalls += 1;
    return fn(mockTx as unknown as PrismaTransactionClient);
  }

  async findByUserPage(userId: string, skip: number, take: number) {
    this.findByUserPageCalls.push({ userId, skip, take });
    return this.findByUserPageResult;
  }

  async countByUser(userId: string): Promise<number> {
    this.countByUserCalls.push(userId);
    return this.countByUserResult;
  }

  async findByIdDetailed(id: string) {
    this.findByIdDetailedCalls.push(id);
    return this.findByIdDetailedResult;
  }

  async findConfirmedByUser(): Promise<
    Array<{ eventId: string; categoryId: string; title: string; description: string }>
  > {
    return [];
  }

  async findAdminPage(filter: AdminBookingFilter, skip: number, take: number) {
    this.findAdminPageCalls.push({ filter, skip, take });
    return this.findAdminPageResult;
  }

  async countAdmin(filter: AdminBookingFilter): Promise<number> {
    this.countAdminCalls.push(filter);
    return this.countAdminResult;
  }
}

const FUTURE_DATE = new Date("2030-06-01T18:00:00Z");
const PAST_DATE = new Date("2020-06-01T18:00:00Z");

function makeBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: "booking-1",
    eventId: "event-1",
    userId: "user-1",
    quantity: 2,
    totalPrice: 100,
    status: "CONFIRMED",
    event: {
      id: "event-1",
      title: "Test Event",
      date: new Date("2026-06-01T18:00:00Z"),
      location: "Location",
      imageUrl: null,
    },
    createdAt: new Date("2026-03-01T00:00:00Z"),
    updatedAt: new Date("2026-03-01T00:00:00Z"),
    ...overrides,
  };
}

function serialize(b: ReturnType<typeof makeBooking>) {
  return {
    id: b.id,
    eventId: b.eventId,
    quantity: b.quantity,
    totalPrice: Number(b.totalPrice),
    status: b.status,
    event: {
      id: b.event.id,
      title: b.event.title,
      date: (b.event.date as Date).toISOString(),
      location: b.event.location,
      imageUrl: b.event.imageUrl,
    },
    createdAt: (b.createdAt as Date).toISOString(),
    updatedAt: (b.updatedAt as Date).toISOString(),
  };
}

function makeAdminBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: "booking-1",
    eventId: "event-1",
    userId: "user-1",
    quantity: 2,
    totalPrice: 100,
    status: "CONFIRMED",
    user: { id: "user-1", name: "User", email: "user@test.com" },
    event: {
      id: "event-1",
      title: "Test Event",
      date: new Date("2026-06-01T18:00:00Z"),
      location: "Location",
    },
    createdAt: new Date("2026-03-01T00:00:00Z"),
    updatedAt: new Date("2026-03-01T00:00:00Z"),
    ...overrides,
  };
}

describe("BookingsService", () => {
  let service: BookingsService;
  let bookings: FakeBookingRepository;
  let observer: RecordingObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    bookings = new FakeBookingRepository();
    observer = new RecordingObserver();
    service = new BookingsService(bookings, observer);
  });

  describe("create", () => {
    it("should create a booking successfully", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(null);
      mockTx.booking.create.mockResolvedValue(makeBooking());

      const result = await service.create("user-1", "event-1", 2);
      expect(result).toEqual(serialize(makeBooking()));
      expect(mockTx.event.update).toHaveBeenCalledWith({
        where: { id: "event-1" },
        data: { availableTickets: { decrement: 2 } },
      });
      expect(observer.events).toEqual([
        { type: "booking.created", eventId: "event-1", userId: "user-1" },
      ]);
    });

    it("should reject with 404 when event not found", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([]);
      await expect(service.create("user-1", "no-such", 1)).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should reject with 409 when not enough tickets", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 1,
          price: "50.00",
          date: FUTURE_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(null);
      await expect(service.create("user-1", "event-1", 5)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should reject duplicate with 409", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(makeBooking({ status: "CONFIRMED" }));
      await expect(service.create("user-1", "event-1", 2)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should reject booking a DRAFT event with 409 and stable code", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "DRAFT",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(null);
      await expect(service.create("user-1", "event-1", 2)).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_NOT_PUBLISHED",
      });
      expect(mockTx.booking.create).not.toHaveBeenCalled();
      expect(mockTx.event.update).not.toHaveBeenCalled();
      expect(observer.events).toHaveLength(0);
    });

    it("should reject booking a CANCELLED event with 409 and stable code", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "CANCELLED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(null);
      await expect(service.create("user-1", "event-1", 2)).rejects.toMatchObject({
        statusCode: 409,
        code: "EVENT_CANCELLED",
      });
      expect(mockTx.booking.create).not.toHaveBeenCalled();
      expect(mockTx.event.update).not.toHaveBeenCalled();
      expect(observer.events).toHaveLength(0);
    });

    it("should reject booking for a past event with 409 and stable code", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: PAST_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(null);
      await expect(service.create("user-1", "event-1", 2)).rejects.toMatchObject({
        statusCode: 409,
        code: "BOOKING_EVENT_PAST",
      });
      expect(mockTx.booking.create).not.toHaveBeenCalled();
      expect(mockTx.event.update).not.toHaveBeenCalled();
      expect(observer.events).toHaveLength(0);
    });

    it("should reactivate cancelled booking and decrement the FULL new quantity", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ status: "CANCELLED", quantity: 1, totalPrice: 50 }),
      );
      mockTx.booking.update.mockResolvedValue(
        makeBooking({ quantity: 3, totalPrice: 150 }),
      );

      const result = await service.create("user-1", "event-1", 3);
      expect(result).toEqual(serialize(makeBooking({ quantity: 3, totalPrice: 150 })));
      expect(mockTx.event.update).toHaveBeenCalledWith({
        where: { id: "event-1" },
        data: { availableTickets: { decrement: 3 } },
      });
      expect(observer.events).toEqual([
        { type: "booking.created", eventId: "event-1", userId: "user-1" },
      ]);
    });

    it("should decrement full quantity on same-quantity rebooking (not zero)", async () => {
      mockTx.$queryRawUnsafe.mockResolvedValue([
        {
          id: "event-1",
          availableTickets: 100,
          price: "50.00",
          date: FUTURE_DATE,
          status: "PUBLISHED",
        },
      ]);
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ status: "CANCELLED", quantity: 2, totalPrice: 100 }),
      );
      mockTx.booking.update.mockResolvedValue(makeBooking());

      await service.create("user-1", "event-1", 2);
      expect(mockTx.event.update).toHaveBeenCalledWith({
        where: { id: "event-1" },
        data: { availableTickets: { decrement: 2 } },
      });
    });
  });

  describe("findByUser", () => {
    it("should return paginated bookings", async () => {
      bookings.findByUserPageResult = [makeBooking() as unknown as BookingWithEvent];
      bookings.countByUserResult = 1;

      const result = await service.findByUser("user-1", 1, 10);
      expect(result.data).toHaveLength(1);
      expect(result.pagination.total).toBe(1);
      expect(bookings.findByUserPageCalls).toEqual([
        { userId: "user-1", skip: 0, take: 10 },
      ]);
      expect(bookings.countByUserCalls).toEqual(["user-1"]);
    });
  });

  describe("findById", () => {
    it("should return booking when owned by user", async () => {
      bookings.findByIdDetailedResult = makeBooking() as unknown as BookingWithEvent;
      const result = await service.findById("booking-1", "user-1");
      expect(result).toEqual(serialize(makeBooking()));
    });

    it("should return null for another user's booking", async () => {
      bookings.findByIdDetailedResult = makeBooking({
        userId: "other-user",
      }) as unknown as BookingWithEvent;
      const result = await service.findById("booking-1", "user-1");
      expect(result).toBeNull();
    });

    it("should return null when not found", async () => {
      bookings.findByIdDetailedResult = null;
      const result = await service.findById("nope", "user-1");
      expect(result).toBeNull();
    });
  });

  describe("cancel", () => {
    it("should cancel and return tickets", async () => {
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ event: { id: "event-1", date: FUTURE_DATE } }),
      );
      mockTx.booking.update.mockResolvedValue(undefined);
      mockTx.event.update.mockResolvedValue(undefined);

      const result = await service.cancel("booking-1", "user-1");
      expect(result).toEqual({ id: "booking-1", status: "CANCELLED" });
      expect(mockTx.event.update).toHaveBeenCalledWith({
        where: { id: "event-1" },
        data: { availableTickets: { increment: 2 } },
      });
      expect(observer.events).toEqual([
        { type: "booking.cancelled", eventId: "event-1", userId: "user-1" },
      ]);
    });

    it("should allow cancel more than 24h before the event", async () => {
      const eventDate = new Date(Date.now() + 48 * 60 * 60 * 1000);
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ event: { id: "event-1", date: eventDate } }),
      );
      mockTx.booking.update.mockResolvedValue(undefined);
      mockTx.event.update.mockResolvedValue(undefined);

      const result = await service.cancel("booking-1", "user-1");
      expect(result).toEqual({ id: "booking-1", status: "CANCELLED" });
      expect(mockTx.event.update).toHaveBeenCalled();
      expect(observer.events).toEqual([
        { type: "booking.cancelled", eventId: "event-1", userId: "user-1" },
      ]);
    });

    it("should reject cancel within 24h of the event with 409 and stable code", async () => {
      const eventDate = new Date(Date.now() + 12 * 60 * 60 * 1000);
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ event: { id: "event-1", date: eventDate } }),
      );

      await expect(service.cancel("booking-1", "user-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "BOOKING_CANCEL_WINDOW_CLOSED",
      });
      expect(mockTx.booking.update).not.toHaveBeenCalled();
      expect(mockTx.event.update).not.toHaveBeenCalled();
      expect(observer.events).toHaveLength(0);
    });

    it("should throw 404 when booking not found", async () => {
      mockTx.booking.findUnique.mockResolvedValue(null);
      await expect(service.cancel("nope", "user-1")).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should throw 403 for another user's booking", async () => {
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({ userId: "other", event: { id: "event-1", date: FUTURE_DATE } }),
      );
      await expect(service.cancel("booking-1", "user-1")).rejects.toMatchObject({
        statusCode: 403,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should throw 400 when already cancelled", async () => {
      mockTx.booking.findUnique.mockResolvedValue(
        makeBooking({
          status: "CANCELLED",
          event: { id: "event-1", date: FUTURE_DATE, status: "PUBLISHED" },
        }),
      );
      await expect(service.cancel("booking-1", "user-1")).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(observer.events).toHaveLength(0);
    });
  });

  describe("findAllAdmin", () => {
    const adminBooking = makeAdminBooking({
      event: { id: "event-1", title: "Event", date: new Date(), location: "Loc" },
    });

    function adminSerialize(b: typeof adminBooking) {
      return {
        id: b.id,
        eventId: b.eventId,
        userId: b.userId,
        quantity: b.quantity,
        totalPrice: Number(b.totalPrice),
        status: b.status,
        user: b.user,
        event: {
          id: (b.event as { id: string }).id,
          title: (b.event as { title: string }).title,
          date: (b.event as { date: Date }).date.toISOString(),
          location: (b.event as { location: string }).location,
        },
        createdAt: (b.createdAt as Date).toISOString(),
        updatedAt: (b.updatedAt as Date).toISOString(),
      };
    }

    it("should return all bookings for admin", async () => {
      bookings.findAdminPageResult = [
        adminBooking as unknown as AdminBookingWithRelations,
      ];
      bookings.countAdminResult = 1;

      const result = await service.findAllAdmin({ page: 1, limit: 10 });
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toEqual(adminSerialize(adminBooking));
    });

    it("should filter by eventId", async () => {
      await service.findAllAdmin({ page: 1, limit: 10, eventId: "event-1" });
      expect(bookings.findAdminPageCalls).toEqual([
        { filter: { eventId: "event-1", status: undefined }, skip: 0, take: 10 },
      ]);
    });

    it("should filter by status", async () => {
      await service.findAllAdmin({ page: 1, limit: 10, status: "CONFIRMED" });
      expect(bookings.findAdminPageCalls).toEqual([
        { filter: { eventId: undefined, status: "CONFIRMED" }, skip: 0, take: 10 },
      ]);
    });
  });
});
