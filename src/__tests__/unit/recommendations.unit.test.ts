import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

const MUSIC_CATEGORY = "test-cat-music";

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function createEventAsAdmin(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/events",
    headers: authHeaders(token),
    payload: {
      title: "Extra Event",
      description: "Extra description",
      date: new Date("2028-08-01T18:00:00Z").toISOString(),
      location: "Київ",
      totalTickets: 50,
      price: 20,
      categoryId: MUSIC_CATEGORY,
      status: "PUBLISHED",
      ...overrides,
    },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

describe("Recommendations — GET /api/recommendations", () => {
  it("returns 401 without a token", async () => {
    const response = await app.inject({ method: "GET", url: "/api/recommendations" });
    expect(response.statusCode).toBe(401);
  });

  it("cold-start returns popularity strategy with scored, explained items", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: authHeaders(token),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      data: Array<{
        event: { id: string };
        score: number;
        components: Record<string, number>;
        reasons: string[];
      }>;
      strategy: string;
    };
    expect(body.strategy).toBe("popularity");
    expect(body.data.length).toBeGreaterThan(0);
    for (const item of body.data) {
      expect(typeof item.score).toBe("number");
      expect(Object.keys(item.components).sort()).toEqual(
        [
          "capacityRatio",
          "dateProximity",
          "historyAffinity",
          "interestCategoryMatch",
          "popularity",
          "textSimilarity",
        ].sort(),
      );
      expect(item.reasons.length).toBeGreaterThanOrEqual(1);
      expect(item.reasons.length).toBeLessThanOrEqual(3);
    }
  });

  it("uses personalized strategy once interests exist and ranks the match first", async () => {
    const token = await getAccessToken(app);
    await app.inject({
      method: "PUT",
      url: "/api/me/interests",
      headers: authHeaders(token),
      payload: { categoryIds: [MUSIC_CATEGORY] },
    });
    const response = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: authHeaders(token),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      data: Array<{ event: { id: string } }>;
      strategy: string;
    };
    expect(body.strategy).toBe("personalized");
    expect(body.data[0]?.event.id).toBe("test-event-1");
  });

  it("uses personalized strategy from history alone", async () => {
    const token = await getAccessToken(app);
    await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: authHeaders(token),
      payload: { eventId: "test-event-2", quantity: 1 },
    });
    const response = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: authHeaders(token),
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { strategy: string }).strategy).toBe("personalized");
  });

  it("supports the ?strategy=upcoming override", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/recommendations?strategy=upcoming",
      headers: authHeaders(token),
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { strategy: string }).strategy).toBe("upcoming");
  });

  it("validates limit and strategy params with 400", async () => {
    const token = await getAccessToken(app);
    for (const url of [
      "/api/recommendations?limit=0",
      "/api/recommendations?limit=21",
      "/api/recommendations?limit=abc",
      "/api/recommendations?strategy=bogus",
    ]) {
      const response = await app.inject({
        method: "GET",
        url,
        headers: authHeaders(token),
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it("excludes draft, cancelled, past, sold-out and already-booked events", async () => {
    const userToken = await getAccessToken(app);
    const adminToken = await getAdminToken(app);

    const draftId = await createEventAsAdmin(adminToken, { status: "DRAFT" });
    const cancelledId = await createEventAsAdmin(adminToken, { status: "DRAFT" });
    const cancelResp = await app.inject({
      method: "PUT",
      url: `/api/events/${cancelledId}`,
      headers: authHeaders(adminToken),
      payload: { status: "CANCELLED" },
    });
    expect(cancelResp.statusCode).toBe(200);
    const pastId = await createEventAsAdmin(adminToken, {
      status: "DRAFT",
      date: new Date("2020-05-01T18:00:00Z").toISOString(),
    });

    // Sold out: the admin takes the single ticket of test-event-2.
    const soldOutBooking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: authHeaders(adminToken),
      payload: { eventId: "test-event-2", quantity: 1 },
    });
    expect(soldOutBooking.statusCode).toBe(201);

    // Already booked: the user books test-event-1.
    const userBooking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: authHeaders(userToken),
      payload: { eventId: "test-event-1", quantity: 1 },
    });
    expect(userBooking.statusCode).toBe(201);

    const response = await app.inject({
      method: "GET",
      url: "/api/recommendations?limit=20",
      headers: authHeaders(userToken),
    });
    expect(response.statusCode).toBe(200);
    const ids = (response.json() as { data: Array<{ event: { id: string } }> }).data.map(
      (item) => item.event.id,
    );
    for (const excluded of [
      draftId,
      cancelledId,
      pastId,
      "test-event-1",
      "test-event-2",
    ]) {
      expect(ids).not.toContain(excluded);
    }
  });
});

describe("Interests — /api/me/interests + /api/me/preferences", () => {
  it("returns 401 without a token", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/api/me/interests" })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/api/me/interests",
          payload: { categoryIds: [] },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/me/preferences",
          payload: { keywords: "x" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("reads and replaces interests", async () => {
    const token = await getAccessToken(app);
    const initial = await app.inject({
      method: "GET",
      url: "/api/me/interests",
      headers: authHeaders(token),
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toEqual({ categoryIds: [], keywords: null });

    const updated = await app.inject({
      method: "PUT",
      url: "/api/me/interests",
      headers: authHeaders(token),
      payload: { categoryIds: [MUSIC_CATEGORY, "test-cat-theatre"] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toEqual({
      categoryIds: [MUSIC_CATEGORY, "test-cat-theatre"],
      keywords: null,
    });
  });

  it("rejects unknown categories with 404 CATEGORY_INVALID", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/me/interests",
      headers: authHeaders(token),
      payload: { categoryIds: ["no-such-category"] },
    });
    expect(response.statusCode).toBe(404);
    expect((response.json() as { code: string }).code).toBe("CATEGORY_INVALID");
  });

  it("rejects inactive categories with 400 CATEGORY_INVALID", async () => {
    const adminToken = await getAdminToken(app);
    const deactivated = await app.inject({
      method: "PATCH",
      url: "/api/categories/test-cat-sport",
      headers: authHeaders(adminToken),
      payload: { isActive: false },
    });
    expect(deactivated.statusCode).toBe(200);

    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/me/interests",
      headers: authHeaders(token),
      payload: { categoryIds: ["test-cat-sport"] },
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as { code: string }).code).toBe("CATEGORY_INVALID");
  });

  it("sets and clears preference keywords with a 500-char cap", async () => {
    const token = await getAccessToken(app);
    const set = await app.inject({
      method: "PATCH",
      url: "/api/me/preferences",
      headers: authHeaders(token),
      payload: { keywords: "джаз, жива музика" },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual({ keywords: "джаз, жива музика" });

    const tooLong = await app.inject({
      method: "PATCH",
      url: "/api/me/preferences",
      headers: authHeaders(token),
      payload: { keywords: "x".repeat(501) },
    });
    expect(tooLong.statusCode).toBe(400);

    const cleared = await app.inject({
      method: "PATCH",
      url: "/api/me/preferences",
      headers: authHeaders(token),
      payload: { keywords: "   " },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toEqual({ keywords: null });
  });
});
