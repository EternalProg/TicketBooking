import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../../modules/admin/admin.service.js";
import type {
  AdminStats,
  CategoryItem,
  ConfirmedBookingRow,
  EventConfirmedSums,
  ReportRepository,
} from "../../repositories/report.repository.js";

function monthStart(offsetFromCurrent: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetFromCurrent, 5),
  );
}

function fixtureEvents(): EventConfirmedSums[] {
  return [
    {
      id: "event-high",
      title: "Almost Sold Out",
      date: new Date("2028-06-01T18:00:00Z"),
      totalTickets: 100,
      category: { id: "cat-music", name: "Music", slug: "music" },
      bookings: 40,
      soldTickets: 85,
      revenue: 4250,
    },
    {
      id: "event-low",
      title: "Quiet Night",
      date: new Date("2028-07-01T18:00:00Z"),
      totalTickets: 200,
      category: { id: "cat-theatre", name: "Theatre", slug: "theatre" },
      bookings: 5,
      soldTickets: 10,
      revenue: 1000,
    },
    {
      id: "event-mid",
      title: "Steady Show",
      date: new Date("2028-08-01T18:00:00Z"),
      totalTickets: 100,
      category: { id: "cat-music", name: "Music", slug: "music" },
      bookings: 25,
      soldTickets: 50,
      revenue: 5000,
    },
    {
      id: "event-empty",
      title: "No Sales Yet",
      date: new Date("2028-09-01T18:00:00Z"),
      totalTickets: 0,
      category: { id: "cat-theatre", name: "Theatre", slug: "theatre" },
      bookings: 0,
      soldTickets: 0,
      revenue: 0,
    },
  ];
}

function fixtureCategories(): CategoryItem[] {
  return [
    { id: "cat-music", name: "Music", slug: "music" },
    { id: "cat-theatre", name: "Theatre", slug: "theatre" },
    { id: "cat-sport", name: "Sport", slug: "sport" },
  ];
}

class FakeReportRepository implements ReportRepository {
  getStatsCalls = 0;
  statsResult: AdminStats = {
    totalUsers: 0,
    totalEvents: 0,
    totalBookings: 0,
    confirmedBookings: 0,
    cancelledBookings: 0,
    totalRevenue: 0,
  };
  events: EventConfirmedSums[] = [];
  bookings: ConfirmedBookingRow[] = [];
  categories: CategoryItem[] = [];

  async getStats(): Promise<AdminStats> {
    this.getStatsCalls += 1;
    return this.statsResult;
  }

  async eventsWithConfirmedSums(): Promise<EventConfirmedSums[]> {
    return this.events;
  }

  async confirmedBookingsInRange(
    dateFrom?: Date,
    dateTo?: Date,
  ): Promise<ConfirmedBookingRow[]> {
    return this.bookings.filter(
      (row) =>
        (dateFrom === undefined || row.createdAt >= dateFrom) &&
        (dateTo === undefined || row.createdAt <= dateTo),
    );
  }

  async categoryList(): Promise<CategoryItem[]> {
    return this.categories;
  }
}

describe("AdminService", () => {
  let service: AdminService;
  let reports: FakeReportRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    reports = new FakeReportRepository();
    service = new AdminService(reports);
  });

  describe("getStats", () => {
    it("should return aggregated stats", async () => {
      reports.statsResult = {
        totalUsers: 10,
        totalEvents: 5,
        totalBookings: 20,
        confirmedBookings: 15,
        cancelledBookings: 5,
        totalRevenue: 500,
      };

      const result = await service.getStats();

      expect(result).toEqual({
        totalUsers: 10,
        totalEvents: 5,
        totalBookings: 20,
        confirmedBookings: 15,
        cancelledBookings: 5,
        totalRevenue: 500,
      });
      expect(reports.getStatsCalls).toBe(1);
    });

    it("should handle zero counts and null revenue", async () => {
      reports.statsResult = {
        totalUsers: 0,
        totalEvents: 0,
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        totalRevenue: 0,
      };

      const result = await service.getStats();

      expect(result).toEqual({
        totalUsers: 0,
        totalEvents: 0,
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        totalRevenue: 0,
      });
    });
  });

  describe("getSummary", () => {
    beforeEach(() => {
      reports.statsResult = {
        totalUsers: 10,
        totalEvents: 4,
        totalBookings: 8,
        confirmedBookings: 6,
        cancelledBookings: 2,
        totalRevenue: 999,
      };
      reports.bookings = [
        {
          eventId: "e1",
          createdAt: new Date("2026-01-10T10:00:00Z"),
          quantity: 2,
          totalPrice: 100,
        },
        {
          eventId: "e2",
          createdAt: new Date("2026-02-10T10:00:00Z"),
          quantity: 3,
          totalPrice: 300,
        },
      ];
    });

    it("should return totals plus ticketsSold and revenue without a range", async () => {
      const result = await service.getSummary({});

      expect(result).toEqual({
        totalUsers: 10,
        totalEvents: 4,
        totalBookings: 8,
        confirmedBookings: 6,
        cancelledBookings: 2,
        ticketsSold: 5,
        totalRevenue: 400,
      });
    });

    it("should filter booking-derived metrics by date range only", async () => {
      const result = await service.getSummary({
        dateFrom: "2026-02-01T00:00:00Z",
        dateTo: "2026-02-28T23:59:59Z",
      });

      expect(result.ticketsSold).toBe(3);
      expect(result.totalRevenue).toBe(300);
      // Global totals stay unfiltered.
      expect(result.totalUsers).toBe(10);
      expect(result.confirmedBookings).toBe(6);
    });

    it("should reject an inverted date range with a stable code", async () => {
      await expect(
        service.getSummary({
          dateFrom: "2026-03-01T00:00:00Z",
          dateTo: "2026-01-01T00:00:00Z",
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: "REPORT_DATE_RANGE_INVALID" });
    });
  });

  describe("getEventReport", () => {
    beforeEach(() => {
      reports.events = fixtureEvents();
    });

    it("should order by occupancy desc by default math (85%, 50%, 5%, 0%)", async () => {
      const result = await service.getEventReport({
        page: 1,
        limit: 10,
        sort: "occupancy",
      });

      expect(result.data.map((row) => row.eventId)).toEqual([
        "event-high",
        "event-mid",
        "event-low",
        "event-empty",
      ]);
      expect(result.data[0]).toMatchObject({
        soldTickets: 85,
        occupancy: 0.85,
        revenue: 4250,
      });
      expect(result.data[3]).toMatchObject({ soldTickets: 0, occupancy: 0 });
      expect(result.pagination).toEqual({ page: 1, limit: 10, total: 4, totalPages: 1 });
    });

    it("should order by revenue desc", async () => {
      const result = await service.getEventReport({
        page: 1,
        limit: 10,
        sort: "revenue",
      });

      expect(result.data.map((row) => row.eventId)).toEqual([
        "event-mid",
        "event-high",
        "event-low",
        "event-empty",
      ]);
    });

    it("should order by bookings desc", async () => {
      const result = await service.getEventReport({
        page: 1,
        limit: 10,
        sort: "bookings",
      });

      expect(result.data.map((row) => row.eventId)).toEqual([
        "event-high",
        "event-mid",
        "event-low",
        "event-empty",
      ]);
    });

    it("should paginate", async () => {
      const result = await service.getEventReport({
        page: 2,
        limit: 3,
        sort: "occupancy",
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0]?.eventId).toBe("event-empty");
      expect(result.pagination).toEqual({ page: 2, limit: 3, total: 4, totalPages: 2 });
    });

    it("should reject an unknown sort with a stable code", async () => {
      await expect(
        service.getEventReport({ page: 1, limit: 10, sort: "date" as never }),
      ).rejects.toMatchObject({ statusCode: 400, code: "REPORT_SORT_INVALID" });
    });
  });

  describe("getCategoryReport", () => {
    it("should roll up events, bookings, tickets and revenue per category", async () => {
      reports.events = fixtureEvents();
      reports.categories = fixtureCategories();

      const result = await service.getCategoryReport();

      expect(result).toEqual([
        {
          categoryId: "cat-music",
          name: "Music",
          slug: "music",
          events: 2,
          bookings: 65,
          tickets: 135,
          revenue: 9250,
        },
        {
          categoryId: "cat-theatre",
          name: "Theatre",
          slug: "theatre",
          events: 2,
          bookings: 5,
          tickets: 10,
          revenue: 1000,
        },
        {
          categoryId: "cat-sport",
          name: "Sport",
          slug: "sport",
          events: 0,
          bookings: 0,
          tickets: 0,
          revenue: 0,
        },
      ]);
    });
  });

  describe("getMonthlyReport", () => {
    it("should bucket the last N months including the current one", async () => {
      reports.bookings = [
        { eventId: "e1", createdAt: monthStart(0), quantity: 2, totalPrice: 200 },
        { eventId: "e2", createdAt: monthStart(-1), quantity: 1, totalPrice: 50 },
        { eventId: "e2", createdAt: monthStart(-1), quantity: 1, totalPrice: 50 },
      ];

      const result = await service.getMonthlyReport({ months: 3 });

      expect(result).toHaveLength(3);
      expect(result[2]?.bookings).toBe(1);
      expect(result[2]?.tickets).toBe(2);
      expect(result[2]?.revenue).toBe(200);
      expect(result[1]).toMatchObject({ bookings: 2, tickets: 2, revenue: 100 });
      expect(result[0]).toMatchObject({ bookings: 0, tickets: 0, revenue: 0 });
      const months = result.map((row) => row.month);
      expect(months).toEqual([...months].sort());
    });

    it("should exclude out-of-window bookings from the monthly window", async () => {
      const now = new Date();
      reports.bookings = [
        {
          eventId: "e1",
          createdAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 5)),
          quantity: 2,
          totalPrice: 200,
        },
        {
          eventId: "e-old",
          createdAt: new Date("2020-01-05T10:00:00Z"),
          quantity: 9,
          totalPrice: 900,
        },
      ];

      const result = await service.getMonthlyReport({ months: 2 });

      expect(result).toHaveLength(2);
      expect(result.reduce((sum, row) => sum + row.bookings, 0)).toBe(1);
      expect(result.reduce((sum, row) => sum + row.tickets, 0)).toBe(2);
      expect(result.reduce((sum, row) => sum + row.revenue, 0)).toBe(200);
    });

    it("should reject months outside 1..24 with a stable code", async () => {
      await expect(service.getMonthlyReport({ months: 0 })).rejects.toMatchObject({
        statusCode: 400,
        code: "REPORT_MONTHS_INVALID",
      });
      await expect(service.getMonthlyReport({ months: 25 })).rejects.toMatchObject({
        statusCode: 400,
        code: "REPORT_MONTHS_INVALID",
      });
    });
  });

  describe("getDemandReport", () => {
    it("should split high (>=0.80) and low (<0.30) occupancy events", async () => {
      reports.events = fixtureEvents();

      const result = await service.getDemandReport();

      expect(result.high.map((row) => row.eventId)).toEqual(["event-high"]);
      // 0.05 and 0 (total = 0) both fall below 0.30.
      expect(result.low.map((row) => row.eventId)).toEqual(["event-empty", "event-low"]);
      expect(result.thresholds).toEqual({ high: 0.8, low: 0.3 });
    });
  });
});
