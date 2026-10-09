import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toUserMessage } from "../auth/AuthContext.tsx";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  GoldLink,
  Pagination,
  Skeleton,
} from "../components/ui.tsx";
import {
  cancelBooking,
  listMyBookings,
  toBookingMessage,
} from "../lib/bookings.ts";
import type { Booking } from "../lib/bookings.ts";
import { formatEventDate, formatPrice } from "../lib/format.ts";

const PAGE_LIMIT = 10;

function statusBadge(status: Booking["status"]) {
  return status === "CONFIRMED" ? (
    <Badge tone="success">Підтверджено</Badge>
  ) : (
    <Badge tone="muted">Скасовано</Badge>
  );
}

/**
 * Inline cancel confirmation (no external modal lib): replaces the cancel
 * button while a booking awaits confirmation. The 24h-cutoff hint is always
 * visible here so the backend rule is discoverable before attempting.
 */
function ConfirmRow({
  pending,
  onConfirm,
  onDismiss,
}: {
  pending: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-charcoal-600 bg-charcoal-800 p-3">
      <p className="text-sm text-ivory-300">
        Скасувати це бронювання? Квитки повернуться в продаж. Зверніть увагу:
        скасування можливе не пізніше ніж за 24 години до початку події.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="danger"
          loading={pending}
          onClick={onConfirm}
        >
          Так, скасувати
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={onDismiss}
        >
          Залишити
        </Button>
      </div>
    </div>
  );
}

function BookingCard({
  booking,
  confirming,
  cancelling,
  onAskConfirm,
  onDismissConfirm,
  onConfirmCancel,
}: {
  booking: Booking;
  confirming: boolean;
  cancelling: boolean;
  onAskConfirm: () => void;
  onDismissConfirm: () => void;
  onConfirmCancel: () => void;
}) {
  const cancelled = booking.status === "CANCELLED";
  return (
    <article
      className={`flex flex-col gap-3 rounded-lg border bg-charcoal-900 p-5 shadow-lg ${
        cancelled ? "border-charcoal-700 opacity-70" : "border-charcoal-700"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {statusBadge(booking.status)}
        <span className="text-xs text-ivory-500">
          {booking.quantity} квит. · {formatPrice(booking.totalPrice)}
        </span>
      </div>
      <div>
        <Link
          to={`/events/${booking.eventId}`}
          className="font-display text-lg leading-snug text-ivory-100 hover:text-gold-300"
        >
          {booking.event.title}
        </Link>
        <p className="mt-1 text-sm text-ivory-500">
          {formatEventDate(booking.event.date)} · {booking.event.location}
        </p>
      </div>
      {cancelled ? null : confirming ? (
        <ConfirmRow
          pending={cancelling}
          onConfirm={onConfirmCancel}
          onDismiss={onDismissConfirm}
        />
      ) : (
        <div>
          <Button type="button" variant="ghost" onClick={onAskConfirm}>
            Скасувати бронювання
          </Button>
        </div>
      )}
    </article>
  );
}

export function BookingsPage() {
  const [page, setPage] = useState(1);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<
    { tone: "ok" | "error"; text: string } | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    listMyBookings(page, PAGE_LIMIT)
      .then((result) => {
        if (cancelled) return;
        setBookings(result.data);
        setTotalPages(result.pagination.totalPages);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setBookings(null);
        setLoadError(toUserMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [page, retryCount]);

  const handleCancel = useCallback(
    async (id: string) => {
      setCancellingId(id);
      setNotice(null);
      try {
        const result = await cancelBooking(id);
        if (result.status === "CANCELLED") {
          setBookings((prev) =>
            prev === null
              ? prev
              : prev.map((item) =>
                  item.id === id ? { ...item, status: "CANCELLED" } : item,
                ),
          );
          setNotice({
            tone: "ok",
            text: "Бронювання скасовано. Квитки повернуто в продаж.",
          });
        }
        setConfirmingId(null);
      } catch (err: unknown) {
        // Includes BOOKING_CANCEL_WINDOW_CLOSED → the exact 24h message.
        setNotice({ tone: "error", text: toBookingMessage(err) });
      } finally {
        setCancellingId(null);
      }
    },
    [],
  );

  function handleRetry(): void {
    setLoadError(null);
    setBookings(null);
    setRetryCount((c) => c + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Мої бронювання</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Історія ваших бронювань. Скасування можливе не пізніше ніж за 24
          години до початку події.
        </p>
      </div>

      {notice?.tone === "error" ? (
        <Alert tone="error">{notice.text}</Alert>
      ) : null}
      {notice?.tone === "ok" ? (
        <div
          role="status"
          className="rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
        >
          {notice.text}
        </div>
      ) : null}

      {bookings === null && loadError === null ? (
        <div className="flex flex-col gap-4" aria-label="Завантаження бронювань">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : loadError !== null ? (
        <div className="flex flex-col gap-4">
          <Alert tone="error">{loadError}</Alert>
          <div>
            <Button type="button" variant="ghost" onClick={handleRetry}>
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : bookings !== null && bookings.length === 0 ? (
        <EmptyState
          title="У вас поки немає бронювань"
          description="Перегляньте афішу та оберіть подію, яка вам до душі."
          action={
            <Link to="/events">
              <Button>До подій</Button>
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {bookings?.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              confirming={confirmingId === booking.id}
              cancelling={cancellingId === booking.id}
              onAskConfirm={() => {
                setConfirmingId(booking.id);
                setNotice(null);
              }}
              onDismissConfirm={() => setConfirmingId(null)}
              onConfirmCancel={() => void handleCancel(booking.id)}
            />
          ))}
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          <p className="text-sm text-ivory-500">
            Скасовані бронювання залишаються в історії.{" "}
            <GoldLink to="/recommendations">
              Переглянути рекомендації
            </GoldLink>
          </p>
        </div>
      )}
    </div>
  );
}
