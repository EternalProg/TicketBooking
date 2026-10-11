/**
 * Typed client for organizer-application endpoints (Phase 13 slice 1 backend).
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - `POST /api/me/organizer-request` (`submitOrganizerRequestBodySchema`,
 *   201 `organizerRequestResponseSchema`; USER only, one PENDING per user;
 *   409 `ORGANIZER_REQUEST_EXISTS`, 403 `ORGANIZER_REQUEST_ROLE_INVALID`)
 *   (`src/modules/organizers/organizer.routes.ts:30-44`,
 *   `organizer.service.ts:24-57`).
 * - `GET /api/me/organizer-request` (200 latest own request; 404
 *   `ORGANIZER_REQUEST_NOT_FOUND` when the user never applied)
 *   (`organizer.routes.ts:46-58`, `organizer.controller.ts:27-39`).
 * - `GET /api/admin/organizer-requests` (`organizerRequestListQuerySchema`
 *   `?page&limit&status`, 200 `organizerRequestListResponseSchema`
 *   `{ data: [{ ...request, user: { id, name, email } }], pagination }`;
 *   ADMIN only) (`organizer.routes.ts:60-74`, `organizer.schema.ts:35-49`).
 * - `PATCH /api/admin/organizer-requests/:id` (`reviewOrganizerRequestBodySchema`
 *   `{ decision: approve|reject, reason? }`; reject without reason is 400
 *   `ORGANIZER_REQUEST_REASON_REQUIRED`; approve promotes to ORGANIZER —
 *   the JWT role is minted at login so the user must RE-LOGIN)
 *   (`organizer.routes.ts:76-91`, `organizer.service.ts:92-155`).
 * - `POST /api/admin/organizers/:userId/demote` (200
 *   `demoteOrganizerResponseSchema` `{ userId, role, suspendedEvents }`;
 *   their DRAFT/PUBLISHED/SUSPENDED owned events → SUSPENDED with reason
 *   «Роль організатора відкликано»; non-organizer is 409
 *   `USER_NOT_ORGANIZER`) (`organizer.routes.ts:93-107`,
 *   `organizer.service.ts:157-200`).
 * - `POST /api/events/:id/suspend` (`suspendEventBodySchema` `{ reason }`
 *   1..500 chars; ADMIN only; any non-CANCELLED → SUSPENDED; CANCELLED is 409
 *   `EVENT_STATUS_TRANSITION_INVALID`; SUSPENDED is invisible publicly and
 *   unbookable with 409 `EVENT_SUSPENDED`)
 *   (`src/modules/events/events.routes.ts:96-111`,
 *   `events.service.ts:243-271`, `bookings.service.ts`).
 */

import { ApiError, api, apiFetch } from "./api.ts";
import type { EventItem } from "./events.ts";

export type OrganizerRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

/** `organizerRequestResponseSchema` field-for-field. */
export interface OrganizerRequest {
  id: string;
  userId: string;
  status: OrganizerRequestStatus;
  message: string | null;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  decidedAt: string | null;
}

/** `organizerRequestDetailResponseSchema` field-for-field. */
export interface OrganizerRequestDetail extends OrganizerRequest {
  user: {
    id: string;
    name: string;
    email: string;
  };
}

export interface OrganizerRequestListResponse {
  data: OrganizerRequestDetail[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** `demoteOrganizerResponseSchema` field-for-field. */
export interface DemoteOrganizerResponse {
  userId: string;
  role: string;
  suspendedEvents: number;
}

/** POST /api/me/organizer-request — 201 with the created request. */
export function submitOrganizerRequest(message?: string): Promise<OrganizerRequest> {
  const body = message !== undefined ? { message } : {};
  return api.post<OrganizerRequest>("/api/me/organizer-request", body);
}

/** GET /api/me/organizer-request — 200 latest own request; 404 if never applied. */
export function getMyOrganizerRequest(): Promise<OrganizerRequest> {
  return api.get<OrganizerRequest>("/api/me/organizer-request");
}

/** GET /api/admin/organizer-requests — paginated list with optional status filter. */
export function listOrganizerRequests(params?: {
  page?: number;
  limit?: number;
  status?: OrganizerRequestStatus;
}): Promise<OrganizerRequestListResponse> {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.set("page", String(params.page));
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.status) query.set("status", params.status);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<OrganizerRequestListResponse>(`/api/admin/organizer-requests${suffix}`);
}

/** PATCH /api/admin/organizer-requests/:id — approve or reject (reason required). */
export function reviewOrganizerRequest(
  id: string,
  decision: "approve" | "reject",
  reason?: string,
): Promise<OrganizerRequest> {
  return api.patch<OrganizerRequest>(
    `/api/admin/organizer-requests/${encodeURIComponent(id)}`,
    reason !== undefined ? { decision, reason } : { decision },
  );
}

/** POST /api/admin/organizers/:userId/demote — 200 with suspended-events count. */
export function demoteOrganizer(userId: string): Promise<DemoteOrganizerResponse> {
  return apiFetch<DemoteOrganizerResponse>(
    `/api/admin/organizers/${encodeURIComponent(userId)}/demote`,
    { method: "POST" },
  );
}

/** POST /api/events/:id/suspend — 200 with the suspended event (ADMIN only). */
export function suspendEvent(id: string, reason: string): Promise<EventItem> {
  return apiFetch<EventItem>(`/api/events/${encodeURIComponent(id)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/**
 * Ukrainian message for any organizer-request failure. Maps every backend
 * error code documented above; falls back to the stable `ApiError` message.
 */
export function toOrganizerRequestMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return "Сталася неочікувана помилка. Спробуйте пізніше.";
  }
  switch (err.rawCode) {
    case "ORGANIZER_REQUEST_EXISTS":
      return "У вас вже є активна заявка на роль організатора.";
    case "ORGANIZER_REQUEST_ROLE_INVALID":
      return "Тільки користувачі з роллю USER можуть подавати заявку на роль організатора.";
    case "ORGANIZER_REQUEST_NOT_FOUND":
      return "Заявку на роль організатора не знайдено.";
    case "ORGANIZER_REQUEST_NOT_PENDING":
      return "Заявка вже розглянута.";
    case "ORGANIZER_REQUEST_REASON_REQUIRED":
      return "Для відхилення заявки потрібно вказати причину.";
    case "USER_NOT_ORGANIZER":
      return "Користувач не є організатором.";
    case "USER_NOT_FOUND":
      return "Користувача не знайдено.";
    case "EVENT_SUSPENDED":
      return "Подію призупинено і вона тимчасово недоступна для бронювання.";
    case "EVENT_STATUS_TRANSITION_INVALID":
      return "Недопустима зміна статусу події.";
    default:
      break;
  }
  if (err.status === 404) return "Запитуваний ресурс не знайдено.";
  return err.message;
}
