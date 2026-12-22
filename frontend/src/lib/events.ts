/**
 * Typed client for public event discovery.
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - `GET /api/events` — query params from `eventListQuerySchema`
 *   (`src/modules/events/events.schema.ts:77-115`); `category` accepts a
 *   category **slug or id** (`EventsService.resolveCategoryFilter`,
 *   `src/modules/events/events.service.ts:214-226`); `dateFrom`/`dateTo`
 *   require `datetime({ offset: true })`, so the client always sends full
 *   ISO strings (`toISOString()`), never date-only input values.
 * - Envelope is `{ data, pagination: { page, limit, total, totalPages } }`
 *   (`eventListResponseSchema`, `events.schema.ts:117-125`).
 * - `GET /api/events/:id` — `eventResponseSchema` (`events.schema.ts:56-75`);
 *   unknown id → `404 { statusCode, error: "Not Found", message: "Event not found" }`
 *   (`src/modules/events/events.controller.ts:30-42`).
 * - `GET /api/categories` — public, active only; item shape
 *   `{ id, name, slug, isActive, createdAt, updatedAt }`
 *   (`src/modules/categories/categories.schema.ts:3-12`).
 */

import { api } from "./api.ts";

export type EventStatus = "DRAFT" | "PUBLISHED" | "CANCELLED" | "SUSPENDED";
export type EventAvailability = "available" | "sold-out";
export type EventSortField = "date" | "price" | "popularity" | "availability";
export type EventSortOrder = "asc" | "desc";

export interface EventCategory {
  id: string;
  name: string;
  slug: string;
}

export interface EventItem {
  id: string;
  title: string;
  description: string;
  date: string;
  location: string;
  totalTickets: number;
  availableTickets: number;
  price: number;
  imageUrl: string | null;
  status: EventStatus;
  /** Moderation reason while SUSPENDED; null otherwise (`eventResponseSchema`). */
  suspendReason: string | null;
  /** Owner for ORGANIZER-created events; null for admin platform events. */
  organizerId: string | null;
  category: EventCategory;
  createdBy: {
    id: string;
    name: string;
  };
  createdAt: string;
  soldTickets: number;
  occupancy: number;
}

export interface EventListParams {
  page?: number;
  limit?: number;
  /** Category slug or id (backend resolves either; unknown/inactive → 400). */
  category?: string;
  search?: string;
  /** Full ISO datetimes with offset — never date-only strings. */
  dateFrom?: string;
  dateTo?: string;
  status?: EventStatus;
  minPrice?: number;
  maxPrice?: number;
  availability?: EventAvailability;
  sort?: EventSortField;
  order?: EventSortOrder;
  scope?: "public" | "own";
}

export interface EventListResponse {
  data: EventItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export function listEvents(params: EventListParams): Promise<EventListResponse> {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.category) query.set("category", params.category);
  if (params.search) query.set("search", params.search);
  if (params.dateFrom) query.set("dateFrom", params.dateFrom);
  if (params.dateTo) query.set("dateTo", params.dateTo);
  if (params.status) query.set("status", params.status);
  if (params.minPrice !== undefined) query.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) query.set("maxPrice", String(params.maxPrice));
  if (params.availability) query.set("availability", params.availability);
  if (params.sort) query.set("sort", params.sort);
  if (params.order) query.set("order", params.order);
  if (params.scope) query.set("scope", params.scope);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<EventListResponse>(`/api/events${suffix}`);
}

export function getEvent(id: string): Promise<EventItem> {
  return api.get<EventItem>(`/api/events/${encodeURIComponent(id)}`);
}

export function listCategories(): Promise<Category[]> {
  return api.get<Category[]>("/api/categories");
}
