/**
 * Typed client for admin endpoints (ADMIN role only, `RequireAdmin` guard).
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - Events: `POST /api/events` (`createEventBodySchema`, 201 `createEventResponseSchema`),
 *   `PUT /api/events/:id` (`updateEventBodySchema`, 200 `eventResponseSchema` —
 *   fields, category, or lifecycle status), `DELETE /api/events/:id`
 *   (200 `{ message }`; 409 `EVENT_HAS_BOOKINGS` when bookings exist)
 *   (`src/modules/events/events.routes.ts:62-112`,
 *   `events.service.ts:182-212`).
 * - Lifecycle (`events.service.ts:10-17,179-198,322-331`):
 *   `DRAFT → PUBLISHED|CANCELLED|SUSPENDED`, `PUBLISHED → CANCELLED|SUSPENDED`,
 *   `SUSPENDED → PUBLISHED|DRAFT|CANCELLED`, `CANCELLED → (terminal)`;
 *   anything else is `409 EVENT_STATUS_TRANSITION_INVALID`. Only ADMIN
 *   restores SUSPENDED explicitly (`PUT /api/events/:id` with the target
 *   status); an ORGANIZER content edit on SUSPENDED auto-returns it to DRAFT
 *   for re-moderation. Moderation entry point is
 *   `POST /api/events/:id/suspend` (`{ reason }`, ADMIN only). Publishing
 *   with a past date is `409 EVENT_PUBLISH_PAST`; lowering `totalTickets`
 *   below sold is `409 EVENT_CAPACITY_BELOW_SOLD`; unknown/inactive
 *   `categoryId` is `404/400 CATEGORY_INVALID`; touching foreign/platform
 *   events as ORGANIZER is `403 EVENT_ORGANIZER_FORBIDDEN`; booking a
 *   SUSPENDED event is `409 EVENT_SUSPENDED`.
 * - Categories: `POST /api/categories` (`{ name, slug }`, slug immutable),
 *   `PATCH /api/categories/:id` (`{ name?, isActive? }` — rename/deactivate);
 *   duplicate name/slug is `409 CATEGORY_DUPLICATE`; the UI offers no hard
 *   delete — deactivation is the directory policy
 *   (`src/modules/categories/categories.routes.ts:43-72`,
 *   `categories.service.ts:17-55`).
 * - Reports (all `GET`, admin-only, `src/modules/admin/admin.routes.ts:31-116`):
 *   `/api/admin/stats` → `{ totalUsers, totalEvents, totalBookings,
 *   confirmedBookings, cancelledBookings, totalRevenue }`
 *   (`admin.schema.ts:3-10`); `/api/admin/reports/summary` (+ optional
 *   `dateFrom`/`dateTo` full ISO datetimes) → same totals plus `ticketsSold`
 *   and range-filtered revenue (`admin.schema.ts:12-38`,
 *   `admin.service.ts:30-54`); `/api/admin/reports/events` (`?page&limit&sort`
 *   in `occupancy|revenue|bookings`) → `{ data, pagination }` of
 *   `{ eventId, title, date, category, totalTickets, bookings, soldTickets,
 *   revenue, occupancy }` (`admin.schema.ts:40-72`);
 *   `/api/admin/reports/categories` → array of `{ categoryId, name, slug,
 *   events, bookings, tickets, revenue }` (`admin.schema.ts:74-84`);
 *   `/api/admin/reports/monthly` (`?months` 1..24, default 12) → array of
 *   `{ month: "YYYY-MM", bookings, tickets, revenue }` (`admin.schema.ts:86-97`);
 *   `/api/admin/reports/demand` → `{ high, low, thresholds: { high: 0.8,
 *   low: 0.3 } }` (`admin.schema.ts:99-105`, `src/domain/reporting.ts:5-8`).
 * - `dateFrom`/`dateTo` require `datetime({ offset: true })` — the client
 *   always sends full ISO strings (`toISOString()`), never date-only values.
 */

import { ApiError, api, apiFetch } from "./api.ts";
import type { Category, EventItem, EventStatus } from "./events.ts";

export type { Category, EventItem, EventStatus };

/** POST /api/events body (`createEventBodySchema`). */
export interface CreateEventBody {
  title: string;
  description: string;
  /** Full ISO datetime with offset. */
  date: string;
  location: string;
  totalTickets: number;
  price: number;
  imageUrl?: string;
  categoryId: string;
  status?: EventStatus;
}

/** PUT /api/events/:id body (`updateEventBodySchema`). */
export interface UpdateEventBody {
  title?: string;
  description?: string;
  /** Full ISO datetime with offset. */
  date?: string;
  location?: string;
  totalTickets?: number;
  price?: number;
  imageUrl?: string | null;
  categoryId?: string;
  status?: EventStatus;
}

/** POST /api/categories body (`createCategoryBodySchema`). */
export interface CreateCategoryBody {
  name: string;
  slug: string;
}

/** PATCH /api/categories/:id body (`updateCategoryBodySchema`). */
export interface UpdateCategoryBody {
  name?: string;
  isActive?: boolean;
}

export interface AdminStats {
  totalUsers: number;
  totalEvents: number;
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  totalRevenue: number;
}

export interface SummaryReport extends AdminStats {
  ticketsSold: number;
}

export interface EventReportRow {
  eventId: string;
  title: string;
  date: string;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  totalTickets: number;
  bookings: number;
  soldTickets: number;
  revenue: number;
  occupancy: number;
}

export interface EventReportResponse {
  data: EventReportRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type EventReportSort = "occupancy" | "revenue" | "bookings";

export interface CategoryReportRow {
  categoryId: string;
  name: string;
  slug: string;
  events: number;
  bookings: number;
  tickets: number;
  revenue: number;
}

export interface MonthlyReportRow {
  month: string;
  bookings: number;
  tickets: number;
  revenue: number;
}

export interface DemandReport {
  high: EventReportRow[];
  low: EventReportRow[];
  thresholds: {
    high: number;
    low: number;
  };
}

/** POST /api/events — 201 with the created event. */
export function createEvent(body: CreateEventBody): Promise<EventItem> {
  return api.post<EventItem>("/api/events", body);
}

/** PUT /api/events/:id — 200 with the updated event (fields or lifecycle). */
export function updateEvent(id: string, body: UpdateEventBody): Promise<EventItem> {
  return api.put<EventItem>(`/api/events/${encodeURIComponent(id)}`, body);
}

/** DELETE /api/events/:id — 200 { message }; 409 when bookings exist. */
export function deleteEvent(id: string): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(`/api/events/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** POST /api/categories — 201 with the created category. */
export function createCategory(body: CreateCategoryBody): Promise<Category> {
  return api.post<Category>("/api/categories", body);
}

/** PATCH /api/categories/:id — 200 with the renamed/activated category. */
export function updateCategory(id: string, body: UpdateCategoryBody): Promise<Category> {
  return api.patch<Category>(`/api/categories/${encodeURIComponent(id)}`, body);
}

/** GET /api/admin/stats — system totals. */
export function getAdminStats(): Promise<AdminStats> {
  return api.get<AdminStats>("/api/admin/stats");
}

/** GET /api/admin/reports/summary — totals + range-filtered tickets/revenue. */
export function getSummaryReport(params?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<SummaryReport> {
  const query = new URLSearchParams();
  if (params?.dateFrom) query.set("dateFrom", params.dateFrom);
  if (params?.dateTo) query.set("dateTo", params.dateTo);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<SummaryReport>(`/api/admin/reports/summary${suffix}`);
}

/** GET /api/admin/reports/events — per-event occupancy/revenue, paginated. */
export function getEventReport(params?: {
  page?: number;
  limit?: number;
  sort?: EventReportSort;
}): Promise<EventReportResponse> {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.set("page", String(params.page));
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.sort) query.set("sort", params.sort);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<EventReportResponse>(`/api/admin/reports/events${suffix}`);
}

/** GET /api/admin/reports/categories — per-category popularity. */
export function getCategoryReport(): Promise<CategoryReportRow[]> {
  return api.get<CategoryReportRow[]>("/api/admin/reports/categories");
}

/** GET /api/admin/reports/monthly — monthly booking activity (YYYY-MM). */
export function getMonthlyReport(months?: number): Promise<MonthlyReportRow[]> {
  const suffix = months !== undefined ? `?months=${months}` : "";
  return api.get<MonthlyReportRow[]>(`/api/admin/reports/monthly${suffix}`);
}

/** GET /api/admin/reports/demand — high/low demand lists + thresholds. */
export function getDemandReport(): Promise<DemandReport> {
  return api.get<DemandReport>("/api/admin/reports/demand");
}

/**
 * Ukrainian message for any admin event failure. Maps every backend error
 * code documented above; falls back to the stable `ApiError` message.
 */
export function toAdminEventMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return "Сталася неочікувана помилка. Спробуйте пізніше.";
  }
  switch (err.rawCode) {
    case "EVENT_HAS_BOOKINGS":
      return "Неможливо видалити подію, оскільки на неї вже є бронювання. Скасуйте подію замість видалення.";
    case "EVENT_STATUS_TRANSITION_INVALID":
      return "Недопустима зміна статусу події.";
    case "EVENT_PUBLISH_PAST":
      return "Неможливо опублікувати подію з датою у минулому.";
    case "EVENT_CAPACITY_BELOW_SOLD":
      return "Нова кількість квитків не може бути меншою за кількість вже проданих квитків.";
    case "CATEGORY_INVALID":
      return "Категорію не знайдено або вона неактивна.";
    case "CATEGORY_DUPLICATE":
      return "Категорія з такою назвою або slug вже існує.";
    case "EVENT_SUSPENDED":
      return "Подію призупинено і вона тимчасово недоступна для бронювання.";
    case "EVENT_ORGANIZER_FORBIDDEN":
      return "Ви не є власником цієї події.";
    default:
      break;
  }
  if (err.status === 404) return "Подію не знайдено.";
  return err.message;
}

/**
 * Ukrainian message for any admin category failure. Maps every backend
 * error code documented above; falls back to the stable `ApiError` message.
 */
export function toAdminCategoryMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return "Сталася неочікувана помилка. Спробуйте пізніше.";
  }
  switch (err.rawCode) {
    case "CATEGORY_DUPLICATE":
      return "Категорія з такою назвою або slug вже існує.";
    case "CATEGORY_IN_USE":
      return "Категорія використовується подіями або вподобаннями. Деактивуйте її замість видалення.";
    default:
      break;
  }
  if (err.status === 404) return "Категорію не знайдено.";
  return err.message;
}
