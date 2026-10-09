import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../lib/api.ts";
import { toUserMessage, useAuth } from "../auth/AuthContext.tsx";
import { formatEventDate, formatPrice } from "../lib/format.ts";
import {
  Alert,
  Badge,
  Button,
  GoldLink,
  Skeleton,
} from "../components/ui.tsx";
import { getEvent } from "../lib/events.ts";
import type { EventItem } from "../lib/events.ts";
import { createBooking, toBookingMessage } from "../lib/bookings.ts";
import type { Booking } from "../lib/bookings.ts";

function EventNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 py-16 text-center">
      <p className="font-display text-6xl text-gold-400">404</p>
      <h1 className="font-display text-2xl">Подію не знайдено</h1>
      <p className="text-sm text-ivory-300">
        Схоже, такої події не існує або її було видалено.
      </p>
      <Link to="/events">
        <Button>До всіх подій</Button>
      </Link>
    </div>
  );
}

/**
 * Booking widget for authenticated users: quantity stepper capped by the
 * loaded event's `availableTickets` (never a hardcoded constant) → create →
 * success state linking to `/bookings`. Backend 409/400 failures map to
 * Ukrainian messages via `toBookingMessage`.
 */
function BookingWidget({
  event,
  onBooked,
}: {
  event: EventItem;
  onBooked: () => void;
}) {
  const max = Math.max(1, event.availableTickets);
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<Booking | null>(null);

  const safeQuantity = Math.max(1, Math.min(max, quantity));

  async function handleBook(): Promise<void> {
    setPending(true);
    setError(null);
    try {
      const result = await createBooking(event.id, safeQuantity);
      setBooked(result);
      onBooked();
    } catch (err: unknown) {
      setError(toBookingMessage(err));
    } finally {
      setPending(false);
    }
  }

  if (booked !== null) {
    return (
      <div
        role="status"
        className="flex flex-col gap-2 rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
      >
        <p>
          Успішно забронювано: {booked.quantity} квит. на «{event.title}».
        </p>
        <p>
          <GoldLink to="/bookings">Переглянути мої бронювання</GoldLink>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="text-sm text-ivory-300">Кількість квитків:</span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={pending || safeQuantity <= 1}
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            aria-label="Зменшити кількість"
          >
            −
          </Button>
          <span
            className="min-w-8 text-center text-sm font-semibold text-ivory-100"
            aria-live="polite"
          >
            {safeQuantity}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={pending || safeQuantity >= max}
            onClick={() => setQuantity((q) => Math.min(max, q + 1))}
            aria-label="Збільшити кількість"
          >
            +
          </Button>
        </div>
        <span className="text-xs text-ivory-500">Доступно: {max}</span>
      </div>
      {error !== null ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="button" loading={pending} onClick={() => void handleBook()}>
          Забронювати
        </Button>
      </div>
    </div>
  );
}

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAuthenticated } = useAuth();

  const [retryCount, setRetryCount] = useState(0);
  const [item, setItem] = useState<{ key: string; event: EventItem } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [missing, setMissing] = useState<string | null>(null);

  const requestKey = `${id ?? ""}:${retryCount}`;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getEvent(id)
      .then((event) => {
        if (!cancelled) setItem({ key: requestKey, event });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === "NOT_FOUND") {
          setMissing(requestKey);
        } else {
          setFailure({ key: requestKey, message: toUserMessage(err) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, requestKey, retryCount]);

  if (!id) {
    return <EventNotFound />;
  }

  const event = item?.key === requestKey ? item.event : null;
  const error = failure?.key === requestKey ? failure.message : null;
  const notFound = missing === requestKey;
  const isLoading = event === null && error === null && !notFound;

  function handleRetry(): void {
    setFailure(null);
    setMissing(null);
    setRetryCount((c) => c + 1);
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-label="Завантаження події">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  if (notFound) {
    return <EventNotFound />;
  }

  if (error !== null || event === null) {
    return (
      <div className="flex flex-col gap-4">
        <GoldLink to="/events">← До всіх подій</GoldLink>
        <Alert tone="error">{error ?? "Сталася неочікувана помилка."}</Alert>
        <div>
          <Button type="button" variant="ghost" onClick={handleRetry}>
            Спробувати знову
          </Button>
        </div>
      </div>
    );
  }

  const soldOut = event.availableTickets <= 0;
  const percent =
    event.totalTickets > 0
      ? Math.min(100, Math.round((event.soldTickets / event.totalTickets) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-6">
      <GoldLink to="/events">← До всіх подій</GoldLink>

      <article className="flex flex-col gap-5 rounded-lg border border-charcoal-700 bg-charcoal-900 p-6 shadow-lg md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="gold">{event.category.name}</Badge>
          {soldOut ? (
            <Badge tone="danger">Розпродано</Badge>
          ) : (
            <Badge tone="success">Доступно: {event.availableTickets}</Badge>
          )}
        </div>

        <h1 className="font-display text-3xl leading-tight md:text-4xl">
          {event.title}
        </h1>

        {event.imageUrl ? (
          <img
            src={event.imageUrl}
            alt=""
            className="max-h-96 w-full rounded-md object-cover"
          />
        ) : null}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ivory-500">Дата і час</dt>
            <dd className="mt-0.5 text-ivory-100">{formatEventDate(event.date)}</dd>
          </div>
          <div>
            <dt className="text-ivory-500">Місце</dt>
            <dd className="mt-0.5 text-ivory-100">{event.location}</dd>
          </div>
          <div>
            <dt className="text-ivory-500">Ціна</dt>
            <dd className="mt-0.5 font-semibold text-gold-400">
              {formatPrice(event.price)}
            </dd>
          </div>
          <div>
            <dt className="text-ivory-500">Організатор</dt>
            <dd className="mt-0.5 text-ivory-100">{event.createdBy.name}</dd>
          </div>
        </dl>

        <p className="text-sm leading-relaxed text-ivory-300 md:text-base">
          {event.description}
        </p>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-ivory-500">Зайнято місць</span>
            <span className="text-ivory-300" aria-live="polite">
              {event.soldTickets} з {event.totalTickets} ({percent}%)
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-charcoal-700"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Заповненість події"
          >
            <div
              className={`h-full rounded-full ${soldOut ? "bg-red-500" : "bg-gold-500"}`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-charcoal-700 pt-5 sm:flex-row sm:items-center">
          {soldOut ? (
            <Button type="button" disabled title="Квитків більше немає">
              Розпродано
            </Button>
          ) : isAuthenticated ? (
            <BookingWidget event={event} onBooked={handleRetry} />
          ) : (
            <Link to="/login" state={{ from: `/events/${event.id}` }}>
              <Button type="button" title="Увійдіть, щоб забронювати місце">
                Увійдіть, щоб забронювати
              </Button>
            </Link>
          )}
          {!soldOut && !isAuthenticated ? (
            <p className="text-xs text-ivory-500">
              Потрібен обліковий запис, щоб забронювати місце.
            </p>
          ) : null}
        </div>
      </article>
    </div>
  );
}
