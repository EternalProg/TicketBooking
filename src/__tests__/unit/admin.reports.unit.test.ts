import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

const REPORT_URLS = [
  "/api/admin/reports/summary",
  "/api/admin/reports/events",
  "/api/admin/reports/categories",
  "/api/admin/reports/monthly",
  "/api/admin/reports/demand",
];

async function seedBooking() {
  const token = await getAccessToken(app);
  const response = await app.inject({
    method: "POST",
    url: "/api/bookings",
    headers: { authorization: `Bearer ${token}` },
    payload: { eventId: "test-event-1", quantity: 2 },
  });
  expect(response.statusCode).toBe(201);
}

describe("Admin reports — GET /api/admin/reports/summary", () => {
  it("should return totals plus ticketsSold and revenue for admin", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/summary",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      totalUsers: 2,
      totalEvents: 2,
      totalBookings: 1,
      confirmedBookings: 1,
      cancelledBookings: 0,
      ticketsSold: 2,
      totalRevenue: 100,
    });
  });

  it("should accept a date range", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/summary?dateFrom=2020-01-01T00:00:00Z&dateTo=2030-01-01T00:00:00Z",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().ticketsSold).toBe(2);
  });

  it("should reject an inverted date range with 400", async () => {
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/summary?dateFrom=2026-03-01T00:00:00Z&dateTo=2026-01-01T00:00:00Z",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("Admin reports — GET /api/admin/reports/events", () => {
  it("should return per-event rows ordered by occupancy desc", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/events?sort=occupancy",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({
      eventId: "test-event-1",
      soldTickets: 2,
      revenue: 100,
      occupancy: 0.02,
    });
    expect(body.pagination).toMatchObject({ page: 1, total: 2 });
  });

  it("should order by revenue when requested", async () => {
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/events?sort=revenue&limit=1&page=1",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().pagination).toMatchObject({ page: 1, limit: 1, total: 2 });
  });

  it("should reject an unknown sort with 400", async () => {
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/events?sort=date",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("Admin reports — GET /api/admin/reports/categories", () => {
  it("should return per-category rollups", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/categories",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(Array.isArray(body)).toBe(true);
    const music = body.find((row: { slug: string }) => row.slug === "music");
    expect(music).toMatchObject({ events: 1, bookings: 1, tickets: 2, revenue: 100 });
  });
});

describe("Admin reports — GET /api/admin/reports/monthly", () => {
  it("should return 12 monthly buckets by default", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/monthly",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toHaveLength(12);
    const totalBookings = body.reduce(
      (sum: number, row: { bookings: number }) => sum + row.bookings,
      0,
    );
    expect(totalBookings).toBe(1);
  });

  it("should respect the months parameter", async () => {
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/monthly?months=2",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveLength(2);
  });

  it("should reject months outside 1..24 with 400", async () => {
    const adminToken = await getAdminToken(app);
    for (const months of [0, 25, 99]) {
      const response = await app.inject({
        method: "GET",
        url: `/api/admin/reports/monthly?months=${months}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(response.statusCode).toBe(400);
    }
  });
});

describe("Admin reports — GET /api/admin/reports/demand", () => {
  it("should return high/low lists with thresholds", async () => {
    await seedBooking();
    const adminToken = await getAdminToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/demand",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.thresholds).toEqual({ high: 0.8, low: 0.3 });
    expect(body.high).toHaveLength(0);
    expect(body.low).toHaveLength(2);
  });
});

describe("Admin reports — authorization", () => {
  it.each(REPORT_URLS)("should reject non-admin user with 403: %s", async (url) => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "GET",
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(403);
  });

  it.each(REPORT_URLS)("should reject anonymous request with 401: %s", async (url) => {
    const response = await app.inject({ method: "GET", url });
    expect(response.statusCode).toBe(401);
  });
});
