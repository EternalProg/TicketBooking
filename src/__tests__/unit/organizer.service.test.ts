import { describe, it, expect, beforeEach } from "vitest";
import {
  OrganizerService,
  DEMOTE_SUSPEND_REASON,
} from "../../modules/organizers/organizer.service.js";
import type {
  OrganizerRequestFilter,
  OrganizerRequestRepository,
} from "../../repositories/organizer-request.repository.js";
import type { PrismaTransactionClient } from "../../repositories/types.js";
import type { EventNotifier, ObserverEvent } from "../../observers/booking.observer.js";
import type { OrganizerRequestStatus, Role } from "../../types/responses.js";

type FakeUser = { id: string; role: Role };
type FakeRequest = {
  id: string;
  userId: string;
  status: OrganizerRequestStatus;
  message: string | null;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  decidedAt: Date | null;
  user?: { id: string; name: string; email: string };
};
type FakeEvent = {
  id: string;
  organizerId: string | null;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED" | "SUSPENDED";
  suspendReason: string | null;
};

class RecordingObserver implements EventNotifier {
  events: ObserverEvent[] = [];

  async notify(event: ObserverEvent): Promise<void> {
    this.events.push(event);
  }
}

// In-memory transaction emulation: the service callback receives a tx object
// with the same delegate shape it uses in production (user, organizerRequest,
// event). Everything runs synchronously in memory, so no real DB is needed.
class FakeOrganizerRequestRepository implements OrganizerRequestRepository {
  users = new Map<string, FakeUser>();
  requests = new Map<string, FakeRequest>();
  events = new Map<string, FakeEvent>();
  tx: PrismaTransactionClient;

  constructor() {
    const users = this.users;
    const requests = this.requests;
    const events = this.events;
    this.tx = {
      user: {
        findUnique: async (args: { where: { id: string } }) =>
          users.get(args.where.id) ?? null,
        update: async (args: { where: { id: string }; data: { role: Role } }) => {
          const user = users.get(args.where.id);
          if (!user) throw new Error("User not found in fake");
          user.role = args.data.role;
          return user;
        },
      },
      organizerRequest: {
        findFirst: async (args: { where: { userId: string; status: string } }) =>
          [...requests.values()].find(
            (request) =>
              request.userId === args.where.userId &&
              request.status === args.where.status,
          ) ?? null,
        findUnique: async (args: { where: { id: string } }) =>
          requests.get(args.where.id) ?? null,
        create: async (args: { data: { userId: string; message: string | null } }) => {
          const request: FakeRequest = {
            id: `req-${requests.size + 1}`,
            userId: args.data.userId,
            status: "PENDING",
            message: args.data.message,
            reason: null,
            reviewedBy: null,
            reviewedAt: null,
            createdAt: new Date(),
            decidedAt: null,
          };
          requests.set(request.id, request);
          return request;
        },
        update: async (args: { where: { id: string }; data: Partial<FakeRequest> }) => {
          const request = requests.get(args.where.id);
          if (!request) throw new Error("Request not found in fake");
          Object.assign(request, args.data);
          return request;
        },
      },
      event: {
        count: async (args: { where: { organizerId: string; status: string } }) =>
          [...events.values()].filter(
            (event) =>
              event.organizerId === args.where.organizerId &&
              event.status === args.where.status,
          ).length,
        updateMany: async (args: {
          where: { organizerId: string; status: { in: string[] } };
          data: { status: FakeEvent["status"]; suspendReason: string };
        }) => {
          let count = 0;
          for (const event of events.values()) {
            if (
              event.organizerId === args.where.organizerId &&
              args.where.status.in.includes(event.status)
            ) {
              event.status = args.data.status;
              event.suspendReason = args.data.suspendReason;
              count += 1;
            }
          }
          return { count };
        },
      },
    } as unknown as PrismaTransactionClient;
  }

  async transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    return fn(this.tx);
  }

  async findLatestByUserId(userId: string) {
    const latest = [...this.requests.values()]
      .filter((request) => request.userId === userId)
      .sort(
        (left, right) =>
          right.createdAt.getTime() - left.createdAt.getTime() ||
          right.id.localeCompare(left.id),
      )[0];
    if (!latest) return null;
    return {
      ...latest,
      user: { id: latest.userId, name: "User", email: "user@test.com" },
    };
  }

  async findAdminPage(filter: OrganizerRequestFilter, skip: number, take: number) {
    let rows = [...this.requests.values()].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    );
    if (filter.status) rows = rows.filter((request) => request.status === filter.status);
    return rows.slice(skip, skip + take).map((request) => ({
      ...request,
      user: { id: request.userId, name: "User", email: "user@test.com" },
    }));
  }

  async countAdmin(filter: OrganizerRequestFilter): Promise<number> {
    if (!filter.status) return this.requests.size;
    return [...this.requests.values()].filter(
      (request) => request.status === filter.status,
    ).length;
  }
}

describe("OrganizerService", () => {
  let service: OrganizerService;
  let repository: FakeOrganizerRequestRepository;
  let observer: RecordingObserver;

  beforeEach(() => {
    repository = new FakeOrganizerRequestRepository();
    observer = new RecordingObserver();
    service = new OrganizerService(repository, observer);
    repository.users.set("user-1", { id: "user-1", role: "USER" });
    repository.users.set("admin-1", { id: "admin-1", role: "ADMIN" });
  });

  describe("submit", () => {
    it("should create a PENDING request for a USER", async () => {
      const result = await service.submit("user-1", "Хочу проводити концерти");

      expect(result).toMatchObject({
        userId: "user-1",
        status: "PENDING",
        message: "Хочу проводити концерти",
        reason: null,
        reviewedBy: null,
      });
      expect(observer.events).toHaveLength(0);
    });

    it("should store null when no message is given", async () => {
      const result = await service.submit("user-1");
      expect(result.message).toBeNull();
    });

    it("should reject a second pending request with 409 and stable code", async () => {
      await service.submit("user-1", "first");

      await expect(service.submit("user-1", "second")).rejects.toMatchObject({
        statusCode: 409,
        code: "ORGANIZER_REQUEST_EXISTS",
      });
      expect(repository.requests.size).toBe(1);
    });

    it("should reject ORGANIZER applicants with 403 and stable code", async () => {
      repository.users.set("org-1", { id: "org-1", role: "ORGANIZER" });

      await expect(service.submit("org-1")).rejects.toMatchObject({
        statusCode: 403,
        code: "ORGANIZER_REQUEST_ROLE_INVALID",
      });
      expect(repository.requests.size).toBe(0);
    });

    it("should reject ADMIN applicants with 403 and stable code", async () => {
      await expect(service.submit("admin-1")).rejects.toMatchObject({
        statusCode: 403,
        code: "ORGANIZER_REQUEST_ROLE_INVALID",
      });
    });

    it("should return 404 with stable code for an unknown user", async () => {
      await expect(service.submit("ghost")).rejects.toMatchObject({
        statusCode: 404,
        code: "USER_NOT_FOUND",
      });
    });
  });

  describe("review", () => {
    it("should approve and promote the applicant to ORGANIZER", async () => {
      const submitted = await service.submit("user-1", "motivation");

      const result = await service.review(submitted.id, "approve", undefined, "admin-1");

      expect(result).toMatchObject({ id: submitted.id, status: "APPROVED" });
      expect(result.reviewedBy).toBe("admin-1");
      expect(result.decidedAt).not.toBeNull();
      expect(repository.users.get("user-1")?.role).toBe("ORGANIZER");
    });

    it("should return 404 with stable code for an unknown request", async () => {
      await expect(
        service.review("nope", "approve", undefined, "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 404,
        code: "ORGANIZER_REQUEST_NOT_FOUND",
      });
    });

    it("should reject approving when the applicant is no longer a USER with 403", async () => {
      const submitted = await service.submit("user-1");
      // Role changed between application and review: approve must fail
      // without touching the request.
      repository.users.get("user-1")!.role = "ORGANIZER";

      await expect(
        service.review(submitted.id, "approve", undefined, "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "ORGANIZER_REQUEST_ROLE_INVALID",
      });
      expect(repository.requests.get(submitted.id)?.status).toBe("PENDING");
    });

    it("should return 404 when approving and the applicant is gone", async () => {
      const submitted = await service.submit("user-1");
      repository.users.delete("user-1");

      await expect(
        service.review(submitted.id, "approve", undefined, "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 404,
        code: "USER_NOT_FOUND",
      });
      expect(repository.requests.get(submitted.id)?.status).toBe("PENDING");
    });

    it("should reject a second review with 409 and stable code", async () => {
      const submitted = await service.submit("user-1");
      await service.review(submitted.id, "approve", undefined, "admin-1");

      await expect(
        service.review(submitted.id, "reject", "too late", "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "ORGANIZER_REQUEST_NOT_PENDING",
      });
    });

    it("should require a reason for rejection with 400 and stable code", async () => {
      const submitted = await service.submit("user-1");

      await expect(
        service.review(submitted.id, "reject", undefined, "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: "ORGANIZER_REQUEST_REASON_REQUIRED",
      });
      await expect(
        service.review(submitted.id, "reject", "   ", "admin-1"),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: "ORGANIZER_REQUEST_REASON_REQUIRED",
      });
      // Still pending and still a plain user.
      expect(repository.requests.get(submitted.id)?.status).toBe("PENDING");
      expect(repository.users.get("user-1")?.role).toBe("USER");
    });

    it("should reject with a reason and keep the USER role", async () => {
      const submitted = await service.submit("user-1");

      const result = await service.review(
        submitted.id,
        "reject",
        "Недостатньо інформації",
        "admin-1",
      );

      expect(result).toMatchObject({
        status: "REJECTED",
        reason: "Недостатньо інформації",
      });
      expect(repository.users.get("user-1")?.role).toBe("USER");
    });

    it("should allow re-applying after a rejection", async () => {
      const first = await service.submit("user-1");
      await service.review(first.id, "reject", "Спробуйте ще раз", "admin-1");

      const second = await service.submit("user-1", "Нова спроба");

      expect(second.status).toBe("PENDING");
      expect(second.id).not.toBe(first.id);
      expect(repository.requests.size).toBe(2);
    });
  });

  describe("myRequest and list", () => {
    it("should return null when the user never applied", async () => {
      expect(await service.myRequest("user-1")).toBeNull();
    });

    it("should return the latest request", async () => {
      const first = await service.submit("user-1");
      await service.review(first.id, "reject", "reason", "admin-1");
      // Role stays USER so re-apply is possible.
      const second = await service.submit("user-1");

      const latest = await service.myRequest("user-1");
      expect(latest?.id).toBe(second.id);
      expect(latest?.status).toBe("PENDING");
    });

    it("should paginate and filter the admin list by status", async () => {
      repository.users.set("user-2", { id: "user-2", role: "USER" });
      const first = await service.submit("user-1");
      await service.submit("user-2");
      await service.review(first.id, "approve", undefined, "admin-1");

      const pending = await service.list({ page: 1, limit: 10, status: "PENDING" });
      expect(pending.data).toHaveLength(1);
      expect(pending.data[0]?.userId).toBe("user-2");
      expect(pending.data[0]?.user.email).toBe("user@test.com");
      expect(pending.pagination).toMatchObject({ page: 1, limit: 10, total: 1 });

      const all = await service.list({ page: 1, limit: 10 });
      expect(all.pagination.total).toBe(2);
    });
  });

  describe("demote", () => {
    beforeEach(() => {
      repository.users.set("org-1", { id: "org-1", role: "ORGANIZER" });
      repository.events.set("e-draft", {
        id: "e-draft",
        organizerId: "org-1",
        status: "DRAFT",
        suspendReason: null,
      });
      repository.events.set("e-pub", {
        id: "e-pub",
        organizerId: "org-1",
        status: "PUBLISHED",
        suspendReason: null,
      });
      repository.events.set("e-susp", {
        id: "e-susp",
        organizerId: "org-1",
        status: "SUSPENDED",
        suspendReason: "old reason",
      });
      repository.events.set("e-cancelled", {
        id: "e-cancelled",
        organizerId: "org-1",
        status: "CANCELLED",
        suspendReason: null,
      });
      repository.events.set("e-foreign", {
        id: "e-foreign",
        organizerId: "other",
        status: "PUBLISHED",
        suspendReason: null,
      });
      repository.events.set("e-platform", {
        id: "e-platform",
        organizerId: null,
        status: "PUBLISHED",
        suspendReason: null,
      });
    });

    it("should demote to USER and suspend active owned events with the fixed reason", async () => {
      const result = await service.demote("org-1");

      expect(result).toEqual({ userId: "org-1", role: "USER", suspendedEvents: 3 });
      expect(repository.users.get("org-1")?.role).toBe("USER");
      for (const id of ["e-draft", "e-pub"]) {
        expect(repository.events.get(id)).toMatchObject({
          status: "SUSPENDED",
          suspendReason: DEMOTE_SUSPEND_REASON,
        });
      }
      // Already-suspended rows keep their existing reason but still count.
      expect(repository.events.get("e-susp")).toMatchObject({
        status: "SUSPENDED",
        suspendReason: "old reason",
      });
      // Terminal and foreign rows are untouched.
      expect(repository.events.get("e-cancelled")?.status).toBe("CANCELLED");
      expect(repository.events.get("e-foreign")?.status).toBe("PUBLISHED");
      expect(repository.events.get("e-platform")?.status).toBe("PUBLISHED");
      expect(observer.events).toEqual([{ type: "event.mutated" }]);
    });

    it("should return 404 with stable code for an unknown user", async () => {
      await expect(service.demote("ghost")).rejects.toMatchObject({
        statusCode: 404,
        code: "USER_NOT_FOUND",
      });
    });

    it("should return 409 with stable code when the user is not an organizer", async () => {
      await expect(service.demote("user-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "USER_NOT_ORGANIZER",
      });
      await expect(service.demote("admin-1")).rejects.toMatchObject({
        statusCode: 409,
        code: "USER_NOT_ORGANIZER",
      });
    });
  });
});
