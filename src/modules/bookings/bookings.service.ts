import { prisma } from "../../lib/prisma.js";
import { invalidateEventCache } from "../../lib/redis.js";
import { logger } from "../../lib/logger.js";
import type { BookingsServiceContract } from "../../types/contracts.js";
import { BookingStatus, type Prisma } from "../../generated/prisma/client.js";

const CANCEL_CUTOFF_MS = 24 * 60 * 60 * 1000;

export class BookingsService implements BookingsServiceContract {
  async create(userId: string, eventId: string, quantity: number) {
    const result = await prisma.$transaction(async (tx) => {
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

      if (existing && existing.status === BookingStatus.CONFIRMED) {
        throw new BookingError("You already have a booking for this event", 409);
      }

      if (existing && existing.status === BookingStatus.CANCELLED) {
        const booking = await tx.booking.update({
          where: { id: existing.id },
          data: {
            status: BookingStatus.CONFIRMED,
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

    try {
      await invalidateEventCache(eventId);
    } catch (err) {
      logger.warn({ err, eventId }, "Failed to invalidate event cache after booking");
    }

    return result;
  }

  async findByUser(userId: string, page: number, limit: number) {
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      prisma.booking.findMany({
        where: { userId },
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          event: {
            select: { id: true, title: true, date: true, location: true, imageUrl: true },
          },
        },
      }),
      prisma.booking.count({ where: { userId } }),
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
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        event: {
          select: { id: true, title: true, date: true, location: true, imageUrl: true },
        },
      },
    });

    if (!booking) return null;
    if (booking.userId !== userId) return null;

    return serializeBooking(booking);
  }

  async cancel(id: string, userId: string) {
    const result = await prisma.$transaction(async (tx) => {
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

      if (booking.status !== BookingStatus.CONFIRMED) {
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
        data: { status: BookingStatus.CANCELLED },
      });

      await tx.event.update({
        where: { id: booking.event.id },
        data: { availableTickets: { increment: booking.quantity } },
      });

      return { id, status: "CANCELLED" as const, eventId: booking.event.id };
    });

    try {
      await invalidateEventCache(result.eventId);
    } catch (err) {
      logger.warn(
        { err, eventId: result.eventId },
        "Failed to invalidate event cache after cancel",
      );
    }

    return { id: result.id, status: result.status };
  }

  async findAllAdmin(params: {
    page: number;
    limit: number;
    eventId?: string;
    status?: string;
  }) {
    const skip = (params.page - 1) * params.limit;
    const where: Prisma.BookingWhereInput = {};

    if (params.eventId) where.eventId = params.eventId;
    if (
      params.status === BookingStatus.CONFIRMED ||
      params.status === BookingStatus.CANCELLED
    ) {
      where.status = params.status;
    }

    const [data, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        skip,
        take: params.limit,
        orderBy: { createdAt: "desc" },
        include: {
          user: { select: { id: true, name: true, email: true } },
          event: { select: { id: true, title: true, date: true, location: true } },
        },
      }),
      prisma.booking.count({ where }),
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

export class BookingError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

function serializeBooking(booking: {
  id: string;
  eventId: string;
  quantity: number;
  totalPrice: number | { toString(): string };
  status: string;
  event: {
    id: string;
    title: string;
    date: Date;
    location: string;
    imageUrl: string | null;
  };
  createdAt: Date;
  updatedAt: Date;
}) {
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

function serializeAdminBooking(booking: {
  id: string;
  eventId: string;
  userId: string;
  quantity: number;
  totalPrice: number | { toString(): string };
  status: string;
  user: { id: string; name: string; email: string };
  event: { id: string; title: string; date: Date; location: string };
  createdAt: Date;
  updatedAt: Date;
}) {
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
