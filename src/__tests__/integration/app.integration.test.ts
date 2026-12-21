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

describe("Integration organizer lifecycle (Phase 13)", () => {
  const applicantEmail = "applicant@test.com";
  const applicantPassword = "secret123";

  async function registerApplicant(): Promise<void> {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: applicantEmail, password: applicantPassword, name: "Applicant" },
    });
    expect(response.statusCode).toBe(201);
  }

  async function login(email: string, password: string): Promise<string> {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    return response.json().accessToken as string;
  }

  async function promoteApplicantToOrganizer(): Promise<string> {
    await registerApplicant();
    const applicantToken = await login(applicantEmail, applicantPassword);
    const adminToken = await getAdminToken(app);

    const submitted = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${applicantToken}` },
      payload: { message: "Хочу організовувати події" },
    });
    expect(submitted.statusCode).toBe(201);

    const review = await app.inject({
      method: "PATCH",
      url: `/api/admin/organizer-requests/${submitted.json().id as string}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "approve" },
    });
    expect(review.statusCode).toBe(200);
    expect(review.json().status).toBe("APPROVED");

    return login(applicantEmail, applicantPassword);
  }

  async function createEvent(
    token: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; organizerId: string | null }> {
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: "Organizer Event",
        description: "Desc",
        date: "2028-10-01T18:00:00Z",
        location: "Loc",
        totalTickets: 30,
        price: 15,
        categoryId: "test-cat-music",
        status: "PUBLISHED",
        ...overrides,
      },
    });
    expect(response.statusCode).toBe(201);
    return {
      id: response.json().id as string,
      organizerId: response.json().organizerId as string | null,
    };
  }

  it("should grant the organizer role via token refresh without logging in again", async () => {
    await registerApplicant();
    const session = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: applicantEmail, password: applicantPassword },
    });
    const { accessToken, refreshToken } = session.json() as {
      accessToken: string;
      refreshToken: string;
    };
    const adminToken = await getAdminToken(app);

    const submitted = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {},
    });
    await app.inject({
      method: "PATCH",
      url: `/api/admin/organizer-requests/${submitted.json().id as string}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "approve" },
    });

    const renewed = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken },
    });
    expect(renewed.statusCode).toBe(200);
    const event = await createEvent(renewed.json().accessToken as string);
    expect(event.organizerId).not.toBeNull();
  });

  it("should cancel confirmed bookings when an event is cancelled", async () => {
    const adminToken = await getAdminToken(app);
    const userToken = await getAccessToken(app);
    const event = await createEvent(adminToken, { totalTickets: 10 });

    const booking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${userToken}` },
      payload: { eventId: event.id, quantity: 3 },
    });
    expect(booking.statusCode).toBe(201);

    const cancelled = await app.inject({
      method: "PUT",
      url: `/api/events/${event.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: "CANCELLED" },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().availableTickets).toBe(10);

    const after = await app.inject({
      method: "GET",
      url: `/api/bookings/${booking.json().id as string}`,
      headers: { authorization: `Bearer ${userToken}` },
    });
    expect(after.json().status).toBe("CANCELLED");
  });

  it("should submit once, reject a double submit with 409, and report status", async () => {
    await registerApplicant();
    const token = await login(applicantEmail, applicantPassword);

    const first = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: { message: "Мотивація" },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ status: "PENDING", message: "Мотивація" });

    const second = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe("ORGANIZER_REQUEST_EXISTS");

    const status = await app.inject({
      method: "GET",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().status).toBe("PENDING");
  });

  it("should promote the applicant to ORGANIZER on approval", async () => {
    const organizerToken = await promoteApplicantToOrganizer();
    const adminToken = await getAdminToken(app);

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(me.json().role).toBe("ORGANIZER");

    const list = await app.inject({
      method: "GET",
      url: "/api/admin/organizer-requests?status=APPROVED",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().pagination.total).toBe(1);
  });

  it("should require a rejection reason and allow re-applying afterwards", async () => {
    await registerApplicant();
    const token = await login(applicantEmail, applicantPassword);
    const adminToken = await getAdminToken(app);

    const submitted = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    const id = submitted.json().id as string;

    const withoutReason = await app.inject({
      method: "PATCH",
      url: `/api/admin/organizer-requests/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "reject" },
    });
    expect(withoutReason.statusCode).toBe(400);
    expect(withoutReason.json().code).toBe("ORGANIZER_REQUEST_REASON_REQUIRED");

    const rejected = await app.inject({
      method: "PATCH",
      url: `/api/admin/organizer-requests/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "reject", reason: "Недостатньо інформації" },
    });
    expect(rejected.statusCode).toBe(200);

    const reapply = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(reapply.statusCode).toBe(201);
  });

  it("should scope organizer events to the owner and block foreign mutations with 403", async () => {
    const organizerToken = await promoteApplicantToOrganizer();
    const adminToken = await getAdminToken(app);

    const owned = await createEvent(organizerToken);
    expect(owned.organizerId).not.toBeNull();

    const platform = await createEvent(adminToken, { title: "Platform Event" });
    expect(platform.organizerId).toBeNull();

    const foreignUpdate = await app.inject({
      method: "PUT",
      url: `/api/events/${platform.id}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Hijack" },
    });
    expect(foreignUpdate.statusCode).toBe(403);
    expect(foreignUpdate.json().code).toBe("EVENT_ORGANIZER_FORBIDDEN");

    const ownUpdate = await app.inject({
      method: "PUT",
      url: `/api/events/${owned.id}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Own edit" },
    });
    expect(ownUpdate.statusCode).toBe(200);
  });

  it("should suspend invisibly/unbookably, auto-draft on organizer edit, and restore via admin only", async () => {
    const organizerToken = await promoteApplicantToOrganizer();
    const adminToken = await getAdminToken(app);
    const userToken = await getAccessToken(app);

    const owned = await createEvent(organizerToken);

    const suspend = await app.inject({
      method: "POST",
      url: `/api/events/${owned.id}/suspend`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: "Порушення правил" },
    });
    expect(suspend.statusCode).toBe(200);
    expect(suspend.json()).toMatchObject({
      status: "SUSPENDED",
      suspendReason: "Порушення правил",
    });

    const publicList = await app.inject({ method: "GET", url: "/api/events" });
    expect(
      (publicList.json().data as Array<{ id: string }>).map((event) => event.id),
    ).not.toContain(owned.id);

    const publicDetail = await app.inject({
      method: "GET",
      url: `/api/events/${owned.id}`,
    });
    expect(publicDetail.statusCode).toBe(404);

    const booking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${userToken}` },
      payload: { eventId: owned.id, quantity: 1 },
    });
    expect(booking.statusCode).toBe(409);
    expect(booking.json().code).toBe("EVENT_SUSPENDED");

    const edit = await app.inject({
      method: "PUT",
      url: `/api/events/${owned.id}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Fixed" },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().status).toBe("DRAFT");

    const resuspend = await app.inject({
      method: "POST",
      url: `/api/events/${owned.id}/suspend`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: "Ще раз" },
    });
    expect(resuspend.statusCode).toBe(200);

    const organizerPublish = await app.inject({
      method: "PUT",
      url: `/api/events/${owned.id}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { status: "PUBLISHED" },
    });
    expect(organizerPublish.statusCode).toBe(409);
    expect(organizerPublish.json().code).toBe("EVENT_STATUS_TRANSITION_INVALID");

    const adminPublish = await app.inject({
      method: "PUT",
      url: `/api/events/${owned.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: "PUBLISHED" },
    });
    expect(adminPublish.statusCode).toBe(200);
    expect(adminPublish.json().status).toBe("PUBLISHED");
  });

  it("should demote an organizer and suspend their active events with the fixed reason", async () => {
    const organizerToken = await promoteApplicantToOrganizer();
    const adminToken = await getAdminToken(app);

    const active = await createEvent(organizerToken, { title: "Active" });
    const cancelled = await createEvent(organizerToken, {
      title: "To cancel",
      status: "DRAFT",
    });
    const cancelResponse = await app.inject({
      method: "PUT",
      url: `/api/events/${cancelled.id}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { status: "CANCELLED" },
    });
    expect(cancelResponse.statusCode).toBe(200);

    const meBefore = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    const organizerUserId = meBefore.json().id as string;

    const demote = await app.inject({
      method: "POST",
      url: `/api/admin/organizers/${organizerUserId}/demote`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(demote.statusCode).toBe(200);
    expect(demote.json()).toMatchObject({
      userId: organizerUserId,
      role: "USER",
      suspendedEvents: 1,
    });

    const meAfter = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: {
        authorization: `Bearer ${await login(applicantEmail, applicantPassword)}`,
      },
    });
    expect(meAfter.json().role).toBe("USER");

    const activeDetail = await app.inject({
      method: "GET",
      url: `/api/events/${active.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(activeDetail.json()).toMatchObject({
      status: "SUSPENDED",
      suspendReason: "Роль організатора відкликано",
    });

    const cancelledDetail = await app.inject({
      method: "GET",
      url: `/api/events/${cancelled.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(cancelledDetail.json().status).toBe("CANCELLED");
  });
});
