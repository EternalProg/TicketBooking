import type { BookingsServiceContract } from "../../types/contracts.js";
import type {
  AdminBookingWithRelations,
  BookingRepository,
  BookingWithEvent,
} from "../../repositories/booking.repository.js";
import type { EventNotifier } from "../../observers/booking.observer.js";
import { BookingObserver } from "../../observers/booking.observer.js";
import { BookingError } from "../../domain/errors.js";

const CANCEL_CUTOFF_MS = 24 * 60 * 60 * 1000;

export class BookingsService implements BookingsServiceContract {
  constructor(
    private bookings: BookingRepository,
    private observer: EventNotifier = new BookingObserver(),
  ) {}

  async create(userId: string, eventId: string, quantity: number) {
    const result = await this.bookings.transaction(async (tx) => {
      const [event] = await tx.$queryRawUnsafe<
        Array<{
          id: string;
          availableTickets: number;
          price: string;
          date: Date;
          status: string;
        }>
      >(
        "SELECT id, availableTickets, price, date, status FROM Event WHERE id = ? FOR UPDATE",
        eventId,
      );

      if (!event) {
        throw new BookingError("Event not found", 404);
      }

      if (event.status !== "PUBLISHED") {
        if (event.status === "CANCELLED") {
          throw new BookingError(
            "Неможливо забронювати квитки: подію скасовано",
            409,
            "EVENT_CANCELLED",
          );
        }
        if (event.status === "SUSPENDED") {
          throw new BookingError(
            "Неможливо забронювати квитки: подію призупинено",
            409,
            "EVENT_SUSPENDED",
          );
        }
        throw new BookingError(
          "Неможливо забронювати квитки: подію ще не опубліковано",
          409,
          "EVENT_NOT_PUBLISHED",
        );
      }

      if (new Date(event.date).getTime() <= Date.now()) {
        throw new BookingError(
          "Неможливо забронювати квитки на подію, що вже розпочалася або відбулася",
          409,
          "BOOKING_EVENT_PAST",
        );
      }

      if (event.availableTickets < quantity) {
        throw new BookingError(`Only ${event.availableTickets} tickets available`, 409);
      }

      const existing = await tx.booking.findUnique({
        where: { userId_eventId: { userId, eventId } },
      });

      if (existing && existing.status === "CONFIRMED") {
        throw new BookingError("You already have a booking for this event", 409);
      }

      if (existing && existing.status === "CANCELLED") {
        const booking = await tx.booking.update({
          where: { id: existing.id },
          data: {
            status: "CONFIRMED",
            quantity,
            totalPrice: Number(event.price) * quantity,
          },
          include: {
            event: {
              select: {
                id: true,
                title: true,
                date: true,
                location: true,
                imageUrl: true,
              },
            },
          },
        });

        await tx.event.update({
          where: { id: eventId },
          data: { availableTickets: { decrement: quantity } },
        });

        return serializeBooking(booking);
      }

      const booking = await tx.booking.create({
        data: {
          userId,
          eventId,
          quantity,
          totalPrice: Number(event.price) * quantity,
        },
        include: {
          event: {
            select: { id: true, title: true, date: true, location: true, imageUrl: true },
          },
        },
      });

      await tx.event.update({
        where: { id: eventId },
        data: { availableTickets: { decrement: quantity } },
      });

      return serializeBooking(booking);
    });

    await this.observer.notify({ type: "booking.created", eventId, userId });

    return result;
  }

  async findByUser(userId: string, page: number, limit: number) {
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.bookings.findByUserPage(userId, skip, limit),
      this.bookings.countByUser(userId),
    ]);

    return {
      data: data.map(serializeBooking),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string, userId: string) {
    const booking = await this.bookings.findByIdDetailed(id);

    if (!booking) return null;
    if (booking.userId !== userId) return null;

    return serializeBooking(booking);
  }

  async cancel(id: string, userId: string) {
    const result = await this.bookings.transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id },
        include: {
          event: { select: { id: true, date: true } },
        },
      });

      if (!booking) {
        throw new BookingError("Booking not found", 404);
      }

      if (booking.userId !== userId) {
        throw new BookingError("Not authorized to cancel this booking", 403);
      }

      if (booking.status !== "CONFIRMED") {
        throw new BookingError("Booking is already cancelled", 400);
      }

      if (new Date(booking.event.date).getTime() - Date.now() < CANCEL_CUTOFF_MS) {
        throw new BookingError(
          "Скасування бронювання можливе не пізніше ніж за 24 години до початку події",
          409,
          "BOOKING_CANCEL_WINDOW_CLOSED",
        );
      }

      await tx.booking.update({
        where: { id },
        data: { status: "CANCELLED" },
      });

      await tx.event.update({
        where: { id: booking.event.id },
        data: { availableTickets: { increment: booking.quantity } },
      });

      return { id, status: "CANCELLED" as const, eventId: booking.event.id };
    });

    await this.observer.notify({
      type: "booking.cancelled",
      eventId: result.eventId,
      userId,
    });

    return { id: result.id, status: result.status };
  }

  async findAllAdmin(params: {
    page: number;
    limit: number;
    eventId?: string;
    status?: string;
  }) {
    const skip = (params.page - 1) * params.limit;
    const filter = { eventId: params.eventId, status: params.status };

    const [data, total] = await Promise.all([
      this.bookings.findAdminPage(filter, skip, params.limit),
      this.bookings.countAdmin(filter),
    ]);

    return {
      data: data.map(serializeAdminBooking),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }
}

function serializeBooking(booking: BookingWithEvent) {
  return {
    id: booking.id,
    eventId: booking.eventId,
    quantity: booking.quantity,
    totalPrice: Number(booking.totalPrice),
    status: booking.status,
    event: {
      id: booking.event.id,
      title: booking.event.title,
      date: booking.event.date.toISOString(),
      location: booking.event.location,
      imageUrl: booking.event.imageUrl,
    },
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

function serializeAdminBooking(booking: AdminBookingWithRelations) {
  return {
    id: booking.id,
    eventId: booking.eventId,
    userId: booking.userId,
    quantity: booking.quantity,
    totalPrice: Number(booking.totalPrice),
    status: booking.status,
    user: booking.user,
    event: {
      id: booking.event.id,
      title: booking.event.title,
      date: booking.event.date.toISOString(),
      location: booking.event.location,
    },
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}
