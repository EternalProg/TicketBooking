import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

describe("Events — GET /api/events", () => {
  it("should list events with pagination", async () => {
    const response = await app.inject({ method: "GET", url: "/api/events" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(2);
    expect(body.pagination.total).toBe(2);
  });

  it("should respect page and limit params", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?page=1&limit=1",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(1);
    expect(body.pagination.total).toBe(2);
    expect(body.pagination.totalPages).toBe(2);
  });

  it("should filter by category slug", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?category=music",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]!.title).toContain("Test Event 1");
    expect(body.data[0]!.category.slug).toBe("music");
  });

  it("should filter by category ID", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?category=test-cat-theatre",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]!.title).toBe("Test Event 2");
  });

  it("should reject unknown category filter with 400 and stable code", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?category=no-such-category",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("CATEGORY_INVALID");
  });

  it("should reject inactive category filter for anonymous users with 400", async () => {
    const adminToken = await getAdminToken(app);
    const deactivate = await app.inject({
      method: "PATCH",
      url: "/api/categories/test-cat-music",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(deactivate.statusCode).toBe(200);

    const response = await app.inject({
      method: "GET",
      url: "/api/events?category=music",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("CATEGORY_INVALID");
  });

  it("should hide DRAFT events from the public list but show them to admins", async () => {
    const adminToken = await getAdminToken(app);
    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Draft Event",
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

    const publicList = await app.inject({ method: "GET", url: "/api/events" });
    expect(publicList.json().pagination.total).toBe(2);

    const adminList = await app.inject({
      method: "GET",
      url: "/api/events?status=DRAFT",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminList.statusCode).toBe(200);
    expect(adminList.json().data).toHaveLength(1);
    expect(adminList.json().data[0]!.title).toBe("Draft Event");
  });

  it("should exclude PUBLISHED past events from the public list", async () => {
    const adminToken = await getAdminToken(app);
    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Soon Past Event",
        description: "Desc",
        date: "2028-09-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
      },
    });
    expect(create.statusCode).toBe(201);
    const id = create.json().id as string;

    const publish = await app.inject({
      method: "PUT",
      url: `/api/events/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: "PUBLISHED" },
    });
    expect(publish.statusCode).toBe(200);

    // Date-only updates on an already-PUBLISHED event are allowed to move the
    // date into the past, which isolates the public-list date predicate.
    const backdate = await app.inject({
      method: "PUT",
      url: `/api/events/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { date: "2020-01-01T18:00:00Z" },
    });
    expect(backdate.statusCode).toBe(200);

    const publicList = await app.inject({ method: "GET", url: "/api/events" });
    expect(publicList.statusCode).toBe(200);
    expect(publicList.json().pagination.total).toBe(2);
    expect(publicList.json().data.map((event: { id: string }) => event.id)).not.toContain(
      id,
    );
  });

  it("should search by title", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?search=Event+2",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]!.title).toBe("Test Event 2");
  });

  it("should reject dateFrom after dateTo with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?dateFrom=2028-07-01T00:00:00Z&dateTo=2028-06-01T00:00:00Z",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should reject non-ISO dateFrom with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?dateFrom=not-a-date",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should accept a valid ISO date range", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?dateFrom=2028-06-01T00:00:00Z&dateTo=2028-07-01T00:00:00Z",
    });
    expect(response.statusCode).toBe(200);
  });

  it("should filter by price range", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?minPrice=30&maxPrice=100",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.length).toBeGreaterThan(0);
    for (const event of body.data) {
      expect(event.price).toBeGreaterThanOrEqual(30);
      expect(event.price).toBeLessThanOrEqual(100);
    }
  });

  it("should reject minPrice greater than maxPrice with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?minPrice=100&maxPrice=10",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should reject negative price with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?minPrice=-5",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should filter by availability=available", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?availability=available",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    for (const event of body.data) {
      expect(event.availableTickets).toBeGreaterThan(0);
    }
  });

  it("should filter by availability=sold-out", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?availability=sold-out",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    for (const event of body.data) {
      expect(event.availableTickets).toBe(0);
    }
  });

  it("should reject invalid availability value with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?availability=maybe",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should sort by price ascending by default order", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?sort=price&order=asc&limit=100",
    });
    expect(response.statusCode).toBe(200);
    const prices = response.json().data.map((event: { price: number }) => event.price);
    const sorted = [...prices].sort((a, b) => a - b);
    expect(prices).toEqual(sorted);
  });

  it("should default to ascending order when order is omitted", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?sort=price&limit=100",
    });
    expect(response.statusCode).toBe(200);
    const prices = response.json().data.map((event: { price: number }) => event.price);
    const sorted = [...prices].sort((a, b) => a - b);
    expect(prices).toEqual(sorted);
  });

  it("should sort by price descending", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?sort=price&order=desc&limit=100",
    });
    expect(response.statusCode).toBe(200);
    const prices = response.json().data.map((event: { price: number }) => event.price);
    const sorted = [...prices].sort((a, b) => b - a);
    expect(prices).toEqual(sorted);
  });

  it("should sort by availability descending", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?sort=availability&order=desc&limit=100",
    });
    expect(response.statusCode).toBe(200);
    const availability = response
      .json()
      .data.map((event: { availableTickets: number }) => event.availableTickets);
    const sorted = [...availability].sort((a, b) => b - a);
    expect(availability).toEqual(sorted);
  });

  it("should reject invalid sort value with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?sort=bogus",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should reject invalid order value with 400", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?order=sideways",
    });
    expect(response.statusCode).toBe(400);
  });

  it("should include soldTickets and occupancy in event items", async () => {
    const response = await app.inject({ method: "GET", url: "/api/events" });
    expect(response.statusCode).toBe(200);
    for (const event of response.json().data) {
      expect(event).toHaveProperty("soldTickets");
      expect(event).toHaveProperty("occupancy");
      expect(typeof event.soldTickets).toBe("number");
      expect(typeof event.occupancy).toBe("number");
    }
  });

  it("should combine search, price, availability, and sort", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/events?search=Event&minPrice=0&maxPrice=1000&availability=available&sort=date&order=asc",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.length).toBeGreaterThan(0);
    for (const event of body.data) {
      expect(event.title).toContain("Event");
      expect(event.availableTickets).toBeGreaterThan(0);
    }
  });
});

describe("Events — GET /api/events/:id", () => {
  it("should return event by id with category object and status", async () => {
    const response = await app.inject({ method: "GET", url: "/api/events/test-event-1" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.title).toBe("Test Event 1");
    expect(body.status).toBe("PUBLISHED");
    expect(body.category).toEqual({
      id: "test-cat-music",
      name: "Музика",
      slug: "music",
    });
  });

  it("should return 404 for unknown id", async () => {
    const response = await app.inject({ method: "GET", url: "/api/events/non-existent" });
    expect(response.statusCode).toBe(404);
  });

  it("should return 404 for DRAFT event to anonymous users but 200 to admins", async () => {
    const adminToken = await getAdminToken(app);
    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Hidden Draft",
        description: "Desc",
        date: "2028-09-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
        status: "DRAFT",
      },
    });
    const id = create.json().id as string;

    const anonymous = await app.inject({ method: "GET", url: `/api/events/${id}` });
    expect(anonymous.statusCode).toBe(404);

    const admin = await app.inject({
      method: "GET",
      url: `/api/events/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(admin.statusCode).toBe(200);
    expect(admin.json().status).toBe("DRAFT");
  });
});

describe("Events — POST /api/events (admin)", () => {
  it("should create event as admin and return 201", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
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
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.title).toBe("New Event");
    expect(body.status).toBe("DRAFT");
    expect(body.category.slug).toBe("music");
    expect(body.soldTickets).toBe(0);
    expect(typeof body.soldTickets).toBe("number");
    expect(body.occupancy).toBe(0);
    expect(typeof body.occupancy).toBe("number");
  });

  it("should reject creation with unknown categoryId with 404 and stable code", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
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
        categoryId: "no-such-category",
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("CATEGORY_INVALID");
  });

  it("should reject creation with inactive categoryId with 400", async () => {
    const token = await getAdminToken(app);
    await app.inject({
      method: "PATCH",
      url: "/api/categories/test-cat-music",
      headers: { authorization: `Bearer ${token}` },
      payload: { isActive: false },
    });

    const response = await app.inject({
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
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("CATEGORY_INVALID");
  });

  it("should reject publishing a past event on create with 409", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "Past Event",
        description: "Desc",
        date: "2020-01-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
        status: "PUBLISHED",
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("EVENT_PUBLISH_PAST");
  });

  it("should reject creation by regular user with 403", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "Hack",
        description: "Hack desc",
        date: "2028-08-01T18:00:00Z",
        location: "Hack Loc",
        totalTickets: 10,
        price: 0,
        categoryId: "test-cat-music",
      },
    });
    expect(response.statusCode).toBe(403);
  });

  it("should check the role before validating the body (403, not 400)", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: { title: "Hack" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("should reject unauthenticated request with 401", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      payload: {
        title: "Hack",
        description: "Hack desc",
        date: "2028-08-01T18:00:00Z",
        location: "Hack Loc",
        totalTickets: 10,
        price: 0,
        categoryId: "test-cat-music",
      },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe("Events — PUT /api/events/:id (admin)", () => {
  it("should update event as admin", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
      payload: { title: "Updated Title" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().title).toBe("Updated Title");
  });

  it("should publish a DRAFT event with a future date", async () => {
    const token = await getAdminToken(app);
    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "To Publish",
        description: "Desc",
        date: "2028-09-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
      },
    });
    const id = create.json().id as string;

    const publish = await app.inject({
      method: "PUT",
      url: `/api/events/${id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "PUBLISHED" },
    });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().status).toBe("PUBLISHED");
  });

  it("should reject PUBLISHED→DRAFT with 409 and stable code", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "DRAFT" },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("EVENT_STATUS_TRANSITION_INVALID");
  });

  it("should reject any move from CANCELLED with 409", async () => {
    const token = await getAdminToken(app);
    await app.inject({
      method: "PUT",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "CANCELLED" },
    });

    const republish = await app.inject({
      method: "PUT",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "PUBLISHED" },
    });
    expect(republish.statusCode).toBe(409);
    expect(republish.json().code).toBe("EVENT_STATUS_TRANSITION_INVALID");
  });

  it("should reject publishing a past event with 409", async () => {
    const token = await getAdminToken(app);
    const create = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "Old Draft",
        description: "Desc",
        date: "2028-09-01T18:00:00Z",
        location: "Loc",
        totalTickets: 10,
        price: 5,
        categoryId: "test-cat-music",
      },
    });
    const id = create.json().id as string;

    const publish = await app.inject({
      method: "PUT",
      url: `/api/events/${id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "PUBLISHED", date: "2020-01-01T18:00:00Z" },
    });
    expect(publish.statusCode).toBe(409);
    expect(publish.json().code).toBe("EVENT_PUBLISH_PAST");
  });

  it("should reject update to unknown category with 404", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
      payload: { categoryId: "no-such-category" },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("CATEGORY_INVALID");
  });

  it("should return 404 for unknown event", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/events/non-existent",
      headers: { authorization: `Bearer ${token}` },
      payload: { title: "Nope" },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("Events — DELETE /api/events/:id (admin)", () => {
  it("should delete event as admin", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "DELETE",
      url: "/api/events/test-event-1",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().message).toBe("Event deleted");
  });

  it("should return 404 for unknown event", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "DELETE",
      url: "/api/events/non-existent",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(404);
  });
});
