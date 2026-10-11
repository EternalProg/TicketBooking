import type { OrganizerServiceContract } from "../../types/contracts.js";
import type { OrganizerRequestRepository } from "../../repositories/organizer-request.repository.js";
import type { EventNotifier } from "../../observers/booking.observer.js";
import { BookingObserver } from "../../observers/booking.observer.js";
import { OrganizerError } from "../../domain/errors.js";
import type {
  OrganizerRequestDetailResponse,
  OrganizerRequestResponse,
  OrganizerRequestStatus,
} from "../../types/responses.js";

// Reason stored on events suspended by an organizer-role demotion.
export const DEMOTE_SUSPEND_REASON = "Роль організатора відкликано";

// MySQL 8.4 has no partial/filtered unique indexes, so the "one PENDING
// request per user" rule is enforced here: every create path re-checks for a
// PENDING row inside the same interactive transaction that inserts.
// Accepted limitation: two truly concurrent submits may both pass the check
// (no DB-level constraint can express it); sequential double-submits always
// get 409 ORGANIZER_REQUEST_EXISTS.
export class OrganizerService implements OrganizerServiceContract {
  constructor(
    private requests: OrganizerRequestRepository,
    private observer: EventNotifier = new BookingObserver(),
  ) {}

  async submit(userId: string, message?: string): Promise<OrganizerRequestResponse> {
    return this.requests.transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });
      if (!user) {
        throw new OrganizerError("Користувача не знайдено", 404, "USER_NOT_FOUND");
      }
      if (user.role !== "USER") {
        throw new OrganizerError(
          "Тільки користувачі з роллю USER можуть подавати заявку на роль організатора",
          403,
          "ORGANIZER_REQUEST_ROLE_INVALID",
        );
      }

      const pending = await tx.organizerRequest.findFirst({
        where: { userId, status: "PENDING" },
      });
      if (pending) {
        throw new OrganizerError(
          "У вас вже є активна заявка на роль організатора",
          409,
          "ORGANIZER_REQUEST_EXISTS",
        );
      }

      const created = await tx.organizerRequest.create({
        data: { userId, message: message?.trim() ? message.trim() : null },
      });
      return serializeRequest(created);
    });
  }

  async myRequest(userId: string): Promise<OrganizerRequestResponse | null> {
    const latest = await this.requests.findLatestByUserId(userId);
    if (!latest) return null;
    return serializeRequest(latest);
  }

  async list(params: {
    page: number;
    limit: number;
    status?: OrganizerRequestStatus;
  }): Promise<{
    data: OrganizerRequestDetailResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const skip = (params.page - 1) * params.limit;
    const filter = { status: params.status };

    const [data, total] = await Promise.all([
      this.requests.findAdminPage(filter, skip, params.limit),
      this.requests.countAdmin(filter),
    ]);

    return {
      data: data.map(serializeRequestDetail),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async review(
    id: string,
    decision: "approve" | "reject",
    reason: string | undefined,
    reviewerId: string,
  ): Promise<OrganizerRequestResponse> {
    return this.requests.transaction(async (tx) => {
      const existing = await tx.organizerRequest.findUnique({ where: { id } });
      if (!existing) {
        throw new OrganizerError(
          "Заявку не знайдено",
          404,
          "ORGANIZER_REQUEST_NOT_FOUND",
        );
      }
      if (existing.status !== "PENDING") {
        throw new OrganizerError(
          "Заявка вже розглянута",
          409,
          "ORGANIZER_REQUEST_NOT_PENDING",
        );
      }

      const now = new Date();
      const trimmedReason = reason?.trim() ? reason.trim() : null;

      // Re-check the applicant inside the same transaction before applying
      // anything: the role may have changed between application and review
      // (promoted, demoted, or removed).
      const applicant = await tx.user.findUnique({
        where: { id: existing.userId },
        select: { id: true, role: true },
      });
      if (decision === "approve") {
        if (!applicant) {
          throw new OrganizerError("Користувача не знайдено", 404, "USER_NOT_FOUND");
        }
        if (applicant.role !== "USER") {
          throw new OrganizerError(
            "Тільки користувачі з роллю USER можуть отримати роль організатора",
            403,
            "ORGANIZER_REQUEST_ROLE_INVALID",
          );
        }
      }

      if (decision === "reject") {
        if (!trimmedReason) {
          throw new OrganizerError(
            "Для відхилення заявки потрібно вказати причину",
            400,
            "ORGANIZER_REQUEST_REASON_REQUIRED",
          );
        }
        const updated = await tx.organizerRequest.update({
          where: { id },
          data: {
            status: "REJECTED",
            reason: trimmedReason,
            reviewedBy: reviewerId,
            reviewedAt: now,
            decidedAt: now,
          },
        });
        return serializeRequest(updated);
      }

      const updated = await tx.organizerRequest.update({
        where: { id },
        data: {
          status: "APPROVED",
          reason: trimmedReason,
          reviewedBy: reviewerId,
          reviewedAt: now,
          decidedAt: now,
        },
      });
      await tx.user.update({
        where: { id: existing.userId },
        data: { role: "ORGANIZER" },
      });
      return serializeRequest(updated);
    });
  }

  async demote(userId: string): Promise<{
    userId: string;
    role: "USER";
    suspendedEvents: number;
  }> {
    const result = await this.requests.transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });
      if (!user) {
        throw new OrganizerError("Користувача не знайдено", 404, "USER_NOT_FOUND");
      }
      if (user.role !== "ORGANIZER") {
        throw new OrganizerError(
          "Користувач не є організатором",
          409,
          "USER_NOT_ORGANIZER",
        );
      }

      await tx.user.update({
        where: { id: userId },
        data: { role: "USER" },
      });

      // Active owned events become suspended with a fixed reason; CANCELLED
      // rows keep their terminal status. Events already SUSPENDED keep their
      // existing reason (only DRAFT/PUBLISHED rows are overwritten) but still
      // count as suspended.
      const alreadySuspended = await tx.event.count({
        where: { organizerId: userId, status: "SUSPENDED" },
      });
      const suspended = await tx.event.updateMany({
        where: {
          organizerId: userId,
          status: { in: ["DRAFT", "PUBLISHED"] },
        },
        data: { status: "SUSPENDED", suspendReason: DEMOTE_SUSPEND_REASON },
      });

      return {
        userId,
        role: "USER" as const,
        suspendedEvents: suspended.count + alreadySuspended,
      };
    });

    // Suspended statuses feed the public list cache, so invalidate it.
    await this.observer.notify({ type: "event.mutated" });

    return result;
  }
}

function serializeRequest(request: {
  id: string;
  userId: string;
  status: OrganizerRequestStatus;
  message: string | null;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  decidedAt: Date | null;
}): OrganizerRequestResponse {
  return {
    id: request.id,
    userId: request.userId,
    status: request.status,
    message: request.message,
    reason: request.reason,
    reviewedBy: request.reviewedBy,
    reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
    createdAt: request.createdAt.toISOString(),
    decidedAt: request.decidedAt ? request.decidedAt.toISOString() : null,
  };
}

function serializeRequestDetail(
  request: Parameters<typeof serializeRequest>[0] & {
    user: { id: string; name: string; email: string };
  },
): OrganizerRequestDetailResponse {
  return { ...serializeRequest(request), user: request.user };
}
