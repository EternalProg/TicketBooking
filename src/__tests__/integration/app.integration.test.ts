import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

describe("Integration smoke", () => {
  it("should report healthy infrastructure", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.database).toBe("ok");
  });

  it("should register and login against real services", async () => {
    const registerResponse = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "new@test.com", password: "secret123", name: "New" },
    });
    expect(registerResponse.statusCode).toBe(201);

    const loginResponse = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "new@test.com", password: "secret123" },
    });
    expect(loginResponse.statusCode).toBe(200);
    expect(loginResponse.json()).toHaveProperty("accessToken");
  });

  it("should blacklist a token on logout", async () => {
    const token = await getAccessToken(app);

    const logoutResponse = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logoutResponse.statusCode).toBe(200);

    const meResponse = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meResponse.statusCode).toBe(401);
    expect(meResponse.json().message).toBe("Token has been revoked");
  });

  it("should create and update an event as admin", async () => {
    const token = await getAdminToken(app);

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "New Event",
        description: "New desc",
        date: "2028-08-01T18:00:00Z",
        location: "New Loc",
        totalTickets: 50,
        price: 25,
        categoryId: "test-cat-music",
      },
    });
    expect(createResponse.statusCode).toBe(201);

    const eventId = createResponse.json().id;
    const updateResponse = await app.inject({
      method: "PUT",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { title: "Updated Title" },
    });
    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.json().title).toBe("Updated Title");
  });

  it("should create and cancel a booking transactionally", async () => {
    const token = await getAccessToken(app);

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${token}` },
      payload: { eventId: "test-event-1", quantity: 2 },
    });
    expect(createResponse.statusCode).toBe(201);

    const bookingId = createResponse.json().id;
    const cancelResponse = await app.inject({
      method: "PATCH",
      url: `/api/bookings/${bookingId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(cancelResponse.statusCode).toBe(200);
    expect(cancelResponse.json().status).toBe("CANCELLED");
  });
});

describe("Integration critical paths (Phase 8)", () => {
  it("should decrement capacity on booking and restore it on cancel", async () => {
    const token = await getAccessToken(app);

    const before = await app.inject({ method: "GET", url: "/api/events/test-event-1" });
    expect(before.statusCode).toBe(200);
    const availableBefore = before.json().availableTickets as number;

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${token}` },
      payload: { eventId: "test-event-1", quantity: 2 },
    });
    expect(createResponse.statusCode).toBe(201);

    const during = await app.inject({ method: "GET", url: "/api/events/test-event-1" });
    expect(during.statusCode).toBe(200);
    expect(during.json().availableTickets).toBe(availableBefore - 2);

    const cancelResponse = await app.inject({
      method: "PATCH",
      url: `/api/bookings/${createResponse.json().id}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(cancelResponse.statusCode).toBe(200);

    const after = await app.inject({ method: "GET", url: "/api/events/test-event-1" });
    expect(after.statusCode).toBe(200);
    expect(after.json().availableTickets).toBe(availableBefore);
  });

  it("should reject a duplicate confirmed booking with 409", async () => {
    const token = await getAccessToken(app);

    const first = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${token}` },
      payload: { eventId: "test-event-1", quantity: 1 },
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${token}` },
      payload: { eventId: "test-event-1", quantity: 1 },
    });
    expect(second.statusCode).toBe(409);
  });

  it("should hide DRAFT events from the public list but show them to admins", async () => {
    const adminToken = await getAdminToken(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Draft Lifecycle Event",
        description: "Not yet published",
        date: "2028-09-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
        status: "DRAFT",
      },
    });
    expect(create.statusCode).toBe(201);
    const draftId = create.json().id as string;

    const publicList = await app.inject({ method: "GET", url: "/api/events" });
    expect(publicList.statusCode).toBe(200);
    expect(publicList.json().data.map((event: { id: string }) => event.id)).not.toContain(
      draftId,
    );

    const adminList = await app.inject({
      method: "GET",
      url: "/api/events?status=DRAFT",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminList.statusCode).toBe(200);
    expect(adminList.json().data.map((event: { id: string }) => event.id)).toContain(
      draftId,
    );
  });

  it("should keep admin summary totals consistent after a booking", async () => {
    const userToken = await getAccessToken(app);
    const adminToken = await getAdminToken(app);

    const booking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${userToken}` },
      payload: { eventId: "test-event-1", quantity: 2 },
    });
    expect(booking.statusCode).toBe(201);

    const summary = await app.inject({
      method: "GET",
      url: "/api/admin/reports/summary",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(summary.statusCode).toBe(200);
    const body = summary.json();
    expect(body.confirmedBookings).toBe(1);
    expect(body.ticketsSold).toBe(2);
    expect(body.totalRevenue).toBe(100);
    expect(body.totalBookings).toBe(body.confirmedBookings + body.cancelledBookings);
  });

  it("should reflect an interest update in recommendations strategy", async () => {
    const token = await getAccessToken(app);

    const coldStart = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(coldStart.statusCode).toBe(200);
    expect(coldStart.json().strategy).toBe("popularity");

    const setInterests = await app.inject({
      method: "PUT",
      url: "/api/me/interests",
      headers: { authorization: `Bearer ${token}` },
      payload: { categoryIds: ["test-cat-music"] },
    });
    expect(setInterests.statusCode).toBe(200);
    expect(setInterests.json().categoryIds).toContain("test-cat-music");

    const personalized = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(personalized.statusCode).toBe(200);
    expect(personalized.json().strategy).toBe("personalized");
    expect(Array.isArray(personalized.json().data)).toBe(true);
  });
});
