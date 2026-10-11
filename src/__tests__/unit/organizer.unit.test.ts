import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

const EVENT_PAYLOAD = {
  title: "Organizer Concert",
  description: "A concert run by the new organizer",
  date: "2028-10-01T18:00:00Z",
  location: "Hall",
  totalTickets: 40,
  price: 20,
  categoryId: "test-cat-music",
};

async function registerAndLogin(email: string, name: string): Promise<string> {
  const register = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { email, password: "secret123", name },
  });
  expect(register.statusCode).toBe(201);
  return getAccessToken(app, email, "secret123");
}

async function approveAsOrganizer(
  applicantToken: string,
  email: string,
): Promise<string> {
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

  // Role promotion takes effect on the next login (JWT role is minted at login).
  return getAccessToken(app, email, "secret123");
}

describe("Organizers — POST /api/me/organizer-request", () => {
  it("should accept an application from a USER with 201", async () => {
    const token = await getAccessToken(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: { message: "Хочу організовувати концерти" },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      status: "PENDING",
      message: "Хочу організовувати концерти",
      reason: null,
      reviewedBy: null,
    });
  });

  it("should reject a second pending application with 409 and stable code", async () => {
    const token = await getAccessToken(app);
    const first = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe("ORGANIZER_REQUEST_EXISTS");
  });

  it("should reject applications from ORGANIZER and ADMIN with 403", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const organizerToken = await approveAsOrganizer(applicantToken, "applicant@test.com");

    const asOrganizer = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: {},
    });
    expect(asOrganizer.statusCode).toBe(403);
    expect(asOrganizer.json().code).toBe("ORGANIZER_REQUEST_ROLE_INVALID");

    const adminToken = await getAdminToken(app);
    const asAdmin = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    expect(asAdmin.statusCode).toBe(403);
    expect(asAdmin.json().code).toBe("ORGANIZER_REQUEST_ROLE_INVALID");
  });
});

describe("Organizers — GET /api/me/organizer-request", () => {
  it("should return 404 with stable code when the user never applied", async () => {
    const token = await getAccessToken(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("ORGANIZER_REQUEST_NOT_FOUND");
  });

  it("should return the latest application status", async () => {
    const token = await getAccessToken(app);
    await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: { message: "first" },
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "PENDING", message: "first" });
  });
});

describe("Organizers — admin review and demote", () => {
  it("should list applications with pagination and status filter", async () => {
    const token = await getAccessToken(app);
    await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });

    const adminToken = await getAdminToken(app);
    const list = await app.inject({
      method: "GET",
      url: "/api/admin/organizer-requests?status=PENDING",
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(list.statusCode).toBe(200);
    expect(list.json().pagination.total).toBe(1);
    expect(list.json().data[0]).toMatchObject({
      status: "PENDING",
      user: { email: "user@test.com" },
    });
  });

  it("should approve and promote the applicant to ORGANIZER", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const adminToken = await getAdminToken(app);
    const submitted = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${applicantToken}` },
      payload: {},
    });

    const review = await app.inject({
      method: "PATCH",
      url: `/api/admin/organizer-requests/${submitted.json().id as string}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "approve" },
    });

    expect(review.statusCode).toBe(200);
    expect(review.json().status).toBe("APPROVED");

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: {
        authorization: `Bearer ${await getAccessToken(app, "applicant@test.com", "secret123")}`,
      },
    });
    expect(me.json().role).toBe("ORGANIZER");
  });

  it("should require a reason for rejection and allow re-applying", async () => {
    const applicantToken = await registerAndLogin("reject-me@test.com", "Rejected");
    const adminToken = await getAdminToken(app);
    const submitted = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${applicantToken}` },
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
    expect(rejected.json()).toMatchObject({
      status: "REJECTED",
      reason: "Недостатньо інформації",
    });

    const reapply = await app.inject({
      method: "POST",
      url: "/api/me/organizer-request",
      headers: { authorization: `Bearer ${applicantToken}` },
      payload: {},
    });
    expect(reapply.statusCode).toBe(201);
  });

  it("should return 404 for reviewing an unknown request", async () => {
    const adminToken = await getAdminToken(app);

    const response = await app.inject({
      method: "PATCH",
      url: "/api/admin/organizer-requests/does-not-exist",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "approve" },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("ORGANIZER_REQUEST_NOT_FOUND");
  });
});

describe("Organizers — event ownership and suspension", () => {
  it("should scope created events to the organizer and block foreign mutations with 403", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const organizerToken = await approveAsOrganizer(applicantToken, "applicant@test.com");
    const adminToken = await getAdminToken(app);

    const created = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: EVENT_PAYLOAD,
    });
    expect(created.statusCode).toBe(201);
    const ownId = created.json().id as string;
    const organizerId = created.json().organizerId as string;
    expect(organizerId).not.toBeNull();

    const platform = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { ...EVENT_PAYLOAD, title: "Platform Event" },
    });
    expect(platform.statusCode).toBe(201);
    expect(platform.json().organizerId).toBeNull();

    const foreignUpdate = await app.inject({
      method: "PUT",
      url: `/api/events/${platform.json().id as string}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Hijack" },
    });
    expect(foreignUpdate.statusCode).toBe(403);
    expect(foreignUpdate.json().code).toBe("EVENT_ORGANIZER_FORBIDDEN");

    const foreignDelete = await app.inject({
      method: "DELETE",
      url: `/api/events/${platform.json().id as string}`,
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(foreignDelete.statusCode).toBe(403);

    const ownUpdate = await app.inject({
      method: "PUT",
      url: `/api/events/${ownId}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Own Edit" },
    });
    expect(ownUpdate.statusCode).toBe(200);
    expect(ownUpdate.json().title).toBe("Own Edit");
  });

  it("should hide suspended events publicly, block booking, and auto-draft on organizer edit", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const organizerToken = await approveAsOrganizer(applicantToken, "applicant@test.com");
    const adminToken = await getAdminToken(app);
    const userToken = await getAccessToken(app);

    const created = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { ...EVENT_PAYLOAD, status: "PUBLISHED" },
    });
    expect(created.statusCode).toBe(201);
    const eventId = created.json().id as string;

    const suspend = await app.inject({
      method: "POST",
      url: `/api/events/${eventId}/suspend`,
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
    ).not.toContain(eventId);

    const publicDetail = await app.inject({
      method: "GET",
      url: `/api/events/${eventId}`,
    });
    expect(publicDetail.statusCode).toBe(404);

    const ownerDetail = await app.inject({
      method: "GET",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(ownerDetail.statusCode).toBe(200);

    const booking = await app.inject({
      method: "POST",
      url: "/api/bookings",
      headers: { authorization: `Bearer ${userToken}` },
      payload: { eventId, quantity: 1 },
    });
    expect(booking.statusCode).toBe(409);
    expect(booking.json().code).toBe("EVENT_SUSPENDED");

    const edit = await app.inject({
      method: "PUT",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { title: "Fixed title" },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json()).toMatchObject({ status: "DRAFT", suspendReason: null });
  });

  it("should let only admins publish a suspended event (organizer gets 409)", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const organizerToken = await approveAsOrganizer(applicantToken, "applicant@test.com");
    const adminToken = await getAdminToken(app);

    const created = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { ...EVENT_PAYLOAD, status: "PUBLISHED" },
    });
    const eventId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/events/${eventId}/suspend`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: "Перевірка" },
    });

    const organizerPublish = await app.inject({
      method: "PUT",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { status: "PUBLISHED" },
    });
    expect(organizerPublish.statusCode).toBe(409);
    expect(organizerPublish.json().code).toBe("EVENT_STATUS_TRANSITION_INVALID");

    const adminPublish = await app.inject({
      method: "PUT",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: "PUBLISHED" },
    });
    expect(adminPublish.statusCode).toBe(200);
    expect(adminPublish.json()).toMatchObject({
      status: "PUBLISHED",
      suspendReason: null,
    });
  });

  it("should demote an organizer and suspend their active events", async () => {
    const applicantToken = await registerAndLogin("applicant@test.com", "Applicant");
    const organizerToken = await approveAsOrganizer(applicantToken, "applicant@test.com");
    const adminToken = await getAdminToken(app);

    const created = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${organizerToken}` },
      payload: { ...EVENT_PAYLOAD, status: "PUBLISHED" },
    });
    const eventId = created.json().id as string;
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
        authorization: `Bearer ${await getAccessToken(app, "applicant@test.com", "secret123")}`,
      },
    });
    expect(meAfter.json().role).toBe("USER");

    const detail = await app.inject({
      method: "GET",
      url: `/api/events/${eventId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(detail.json()).toMatchObject({
      status: "SUSPENDED",
      suspendReason: "Роль організатора відкликано",
    });
  });
});

describe("Organizers — owner-scoped listing (GET /api/events)", () => {
  async function makeOrganizer(email: string, name: string): Promise<string> {
    const applicantToken = await registerAndLogin(email, name);
    return approveAsOrganizer(applicantToken, email);
  }

  function ids(response: { json(): unknown }): string[] {
    return (response.json() as { data: Array<{ id: string }> }).data.map(
      (event) => event.id,
    );
  }

  async function createAs(token: string, title: string, status?: string) {
    const response = await app.inject({
      method: "POST",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ...EVENT_PAYLOAD,
        title,
        ...(status ? { status } : {}),
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json().id as string;
  }

  it("should show an organizer their own DRAFT while the public list hides it", async () => {
    const organizerToken = await makeOrganizer("org-a@test.com", "Org A");
    const ownId = await createAs(organizerToken, "Org A Draft");

    const ownList = await app.inject({
      method: "GET",
      url: "/api/events",
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(ownList.statusCode).toBe(200);
    expect(ids(ownList)).toContain(ownId);

    const publicList = await app.inject({ method: "GET", url: "/api/events" });
    expect(publicList.statusCode).toBe(200);
    expect(ids(publicList)).not.toContain(ownId);
    // Public predicate unchanged: only the two seeded PUBLISHED events.
    expect(publicList.json().pagination.total).toBe(2);
  });

  it("should hide foreign drafts, foreign published, and platform events from an organizer", async () => {
    const orgAToken = await makeOrganizer("org-a@test.com", "Org A");
    const orgBToken = await makeOrganizer("org-b@test.com", "Org B");
    const draftId = await createAs(orgAToken, "Org A Draft");
    const publishedId = await createAs(orgAToken, "Org A Published", "PUBLISHED");

    const bList = await app.inject({
      method: "GET",
      url: "/api/events",
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    expect(bList.statusCode).toBe(200);
    expect(ids(bList)).not.toContain(draftId);
    expect(ids(bList)).not.toContain(publishedId);
    expect(ids(bList)).not.toContain("test-event-1");
    expect(bList.json().pagination.total).toBe(0);
  });

  it("should apply ?status= within the organizer's own rows", async () => {
    const organizerToken = await makeOrganizer("org-a@test.com", "Org A");
    const draftId = await createAs(organizerToken, "Org A Draft");
    const publishedId = await createAs(organizerToken, "Org A Published", "PUBLISHED");

    const published = await app.inject({
      method: "GET",
      url: "/api/events?status=PUBLISHED",
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(published.statusCode).toBe(200);
    expect(ids(published)).toEqual([publishedId]);

    const drafts = await app.inject({
      method: "GET",
      url: "/api/events?status=DRAFT",
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    expect(drafts.statusCode).toBe(200);
    expect(ids(drafts)).toEqual([draftId]);
  });

  it("should let ADMIN see every row while USER keeps the public predicate", async () => {
    const organizerToken = await makeOrganizer("org-a@test.com", "Org A");
    const ownId = await createAs(organizerToken, "Org A Draft");
    const adminToken = await getAdminToken(app);

    const adminDrafts = await app.inject({
      method: "GET",
      url: "/api/events?status=DRAFT",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminDrafts.statusCode).toBe(200);
    expect(ids(adminDrafts)).toContain(ownId);

    const adminAll = await app.inject({
      method: "GET",
      url: "/api/events",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminAll.json().pagination.total).toBe(3);

    const userToken = await getAccessToken(app);
    const userList = await app.inject({
      method: "GET",
      url: "/api/events",
      headers: { authorization: `Bearer ${userToken}` },
    });
    expect(userList.statusCode).toBe(200);
    expect(ids(userList)).not.toContain(ownId);
    expect(userList.json().pagination.total).toBe(2);
  });
});
