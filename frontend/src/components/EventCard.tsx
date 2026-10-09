import { Link } from "react-router-dom";
import type { EventItem } from "../lib/events.ts";
import { formatEventDate, formatPrice } from "../lib/format.ts";
import { Badge } from "./ui.tsx";

export function EventCard({ event }: { event: EventItem }) {
  const soldOut = event.availableTickets <= 0;
  const percent =
    event.totalTickets > 0
      ? Math.min(100, Math.round((event.soldTickets / event.totalTickets) * 100))
      : 0;
  return (
    <Link
      to={`/events/${event.id}`}
      className="group flex flex-col gap-3 rounded-lg border border-charcoal-700 bg-charcoal-900 p-5 shadow-lg transition-colors hover:border-gold-600"
    >
      {event.imageUrl ? (
        <img
          src={event.imageUrl}
          alt=""
          loading="lazy"
          className="h-40 w-full rounded-md object-cover"
        />
      ) : null}      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="gold">{event.category.name}</Badge>
        {soldOut ? (
          <Badge tone="danger">Розпродано</Badge>
        ) : (
          <Badge tone="success">Доступно: {event.availableTickets}</Badge>
        )}
      </div>
      <h3 className="font-display text-lg leading-snug text-ivory-100 group-hover:text-gold-300">
        {event.title}
      </h3>
      <p className="text-sm text-ivory-500">
        {formatEventDate(event.date)} · {event.location}
      </p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <span className="text-sm font-semibold text-gold-400">
          {formatPrice(event.price)}
        </span>
        <span className="text-xs text-ivory-500">Зайнято {percent}%</span>
      </div>
    </Link>
  );
}
