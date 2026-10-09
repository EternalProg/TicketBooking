/**
 * Typed client for bookings (authenticated user loop).
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - `POST /api/bookings` — body `{ eventId, quantity }`
 *   (`createBookingBodySchema`, `src/modules/bookings/bookings.schema.ts:3-6`);
 *   `201` with the booking (`bookingResponseSchema`, `bookings.schema.ts:8-23`);
 *   status enum is exactly `"CONFIRMED" | "CANCELLED"`.
 * - `GET /api/bookings?page&limit` — `200 { data, pagination }`
 *   (`bookingListResponseSchema`, `bookings.schema.ts:25-33`); each booking
 *   embeds `event: { id, title, date, location, imageUrl }`, so the history
 *   page needs no follow-up `getEvent` call.
 * - `GET /api/bookings/:id` — `200` booking; unknown/foreign id → `404`.
 *   (`src/modules/bookings/bookings.controller.ts:34-48`).
 * - `PATCH /api/bookings/:id/cancel` — `200 { id, status }`
 *   (`src/modules/bookings/bookings.routes.ts:73-94`,
 *   `bookings.service.ts:157-206`); the 24h cutoff is
 *   `event.date - now < 24h` (`CANCEL_CUTOFF_MS`, `bookings.service.ts:11,178`)
 *   and fails with `409 { code: "BOOKING_CANCEL_WINDOW_CLOSED", ... }`.
 * - Create failures (`bookings.service.ts:19-127`): `404` event not found;
 *   `409 EVENT_CANCELLED` / `EVENT_NOT_PUBLISHED` / `BOOKING_EVENT_PAST`
 *   (all carry a `code`); `409` **without** a code for sold-out
 *   (`"Only N tickets available"`) and duplicate
 *   (`"You already have a booking for this event"`).
 * - Error envelope is `{ statusCode, code?, error, message }`
 *   (`src/lib/http-errors.ts:5-25`); `code` is absent for the two codeless
 *   409s, so the mapper below falls back to matching `ApiError.detail`.
 */

import { ApiError, api } from "./api.ts";

export type BookingStatus = "CONFIRMED" | "CANCELLED";

export interface BookingEventSnapshot {
  id: string;
  title: string;
  date: string;
  location: string;
  imageUrl: string | null;
}

export interface Booking {
  id: string;
  eventId: string;
  quantity: number;
  totalPrice: number;
  status: BookingStatus;
  event: BookingEventSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface BookingListResponse {
  data: Booking[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CancelBookingResponse {
  id: string;
  status: BookingStatus;
}

/** POST /api/bookings — 201 with the created booking. */
export function createBooking(eventId: string, quantity: number): Promise<Booking> {
  return api.post<Booking>("/api/bookings", { eventId, quantity });
}

/** GET /api/bookings — own bookings, paginated. */
export function listMyBookings(page = 1, limit = 10): Promise<BookingListResponse> {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return api.get<BookingListResponse>(`/api/bookings?${query.toString()}`);
}

/** GET /api/bookings/:id — single own booking. */
export function getBooking(id: string): Promise<Booking> {
  return api.get<Booking>(`/api/bookings/${encodeURIComponent(id)}`);
}

/** PATCH /api/bookings/:id/cancel — 200 { id, status }. */
export function cancelBooking(id: string): Promise<CancelBookingResponse> {
  return api.patch<CancelBookingResponse>(
    `/api/bookings/${encodeURIComponent(id)}/cancel`,
  );
}

/**
 * Ukrainian message for any bookings failure. Maps every backend error code
 * and status documented above; falls back to the stable `ApiError` message.
 */
export function toBookingMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return "Сталася неочікувана помилка. Спробуйте пізніше.";
  }
  const detail = err.detail ?? "";
  const lowerDetail = detail.toLowerCase();

  switch (err.rawCode) {
    case "BOOKING_CANCEL_WINDOW_CLOSED":
      // Exact backend wording (bookings.service.ts:178-184).
      return "Скасування бронювання можливе не пізніше ніж за 24 години до початку події.";
    case "BOOKING_EVENT_PAST":
      return "Неможливо забронювати квитки на подію, що вже розпочалася або відбулася.";
    case "EVENT_CANCELLED":
      return "Неможливо забронювати квитки: подію скасовано.";
    case "EVENT_NOT_PUBLISHED":
      return "Неможливо забронювати квитки: подію ще не опубліковано.";
    default:
      break;
  }

  if (err.status === 409) {
    // Codeless 409s are distinguished via the raw detail (never rendered).
    if (lowerDetail.includes("tickets available")) {
      return "Недостатньо вільних квитків для обраної кількості.";
    }
    if (lowerDetail.includes("already have a booking")) {
      return "У вас уже є підтверджене бронювання на цю подію.";
    }
    return "Не вдалося виконати дію через конфлікт бронювання. Спробуйте пізніше.";
  }

  if (err.status === 400) {
    if (lowerDetail.includes("already cancelled")) {
      return "Це бронювання вже скасовано.";
    }
    return "Перевірте правильність введених даних.";
  }

  if (err.status === 404) {
    if (lowerDetail.includes("event")) {
      return "Подію не знайдено.";
    }
    return "Бронювання не знайдено.";
  }

  return err.message;
}
