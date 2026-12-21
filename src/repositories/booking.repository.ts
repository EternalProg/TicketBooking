import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { PrismaTransactionClient } from "./types.js";

export type BookingWithEvent = Prisma.BookingGetPayload<{
  include: {
    event: {
      select: { id: true; title: true; date: true; location: true; imageUrl: true };
    };
  };
}>;

export type AdminBookingWithRelations = Prisma.BookingGetPayload<{
  include: {
    user: { select: { id: true; name: true; email: true } };
    event: { select: { id: true; title: true; date: true; location: true } };
  };
}>;

export interface AdminBookingFilter {
  eventId?: string;
  status?: string;
}

export interface ConfirmedBookingHistoryItem {
  eventId: string;
  categoryId: string;
  title: string;
  description: string;
}

export interface LockedEventRow {
  id: string;
  availableTickets: number;
  price: string;
  date: Date;
  status: string;
}

// Reads the event row with a write lock inside the booking transaction, so
// concurrent bookings of the same event are serialized (no overselling).
export async function lockEventForBooking(
  tx: PrismaTransactionClient,
  eventId: string,
): Promise<LockedEventRow | undefined> {
  const [event] = await tx.$queryRawUnsafe<LockedEventRow[]>(
    "SELECT id, availableTickets, price, date, status FROM Event WHERE id = ? FOR UPDATE",
    eventId,
  );
  return event;
}

export interface BookingRepository {
  transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T>;
  findByUserPage(userId: string, skip: number, take: number): Promise<BookingWithEvent[]>;
  countByUser(userId: string): Promise<number>;
  findByIdDetailed(id: string): Promise<BookingWithEvent | null>;
  findConfirmedByUser(userId: string): Promise<ConfirmedBookingHistoryItem[]>;
  findAdminPage(
    filter: AdminBookingFilter,
    skip: number,
    take: number,
  ): Promise<AdminBookingWithRelations[]>;
  countAdmin(filter: AdminBookingFilter): Promise<number>;
}

export class PrismaBookingRepository implements BookingRepository {
  transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(fn);
  }

  async findByUserPage(
    userId: string,
    skip: number,
    take: number,
  ): Promise<BookingWithEvent[]> {
    return prisma.booking.findMany({
      where: { userId },
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        event: {
          select: { id: true, title: true, date: true, location: true, imageUrl: true },
        },
      },
    });
  }

  async countByUser(userId: string): Promise<number> {
    return prisma.booking.count({ where: { userId } });
  }

  async findByIdDetailed(id: string): Promise<BookingWithEvent | null> {
    return prisma.booking.findUnique({
      where: { id },
      include: {
        event: {
          select: { id: true, title: true, date: true, location: true, imageUrl: true },
        },
      },
    });
  }

  async findConfirmedByUser(userId: string): Promise<ConfirmedBookingHistoryItem[]> {
    const bookings = await prisma.booking.findMany({
      where: { userId, status: "CONFIRMED" },
      include: {
        event: {
          select: { id: true, categoryId: true, title: true, description: true },
        },
      },
    });
    return bookings.map((booking) => ({
      eventId: booking.event.id,
      categoryId: booking.event.categoryId,
      title: booking.event.title,
      description: booking.event.description,
    }));
  }

  async findAdminPage(
    filter: AdminBookingFilter,
    skip: number,
    take: number,
  ): Promise<AdminBookingWithRelations[]> {
    const where = buildAdminWhere(filter);
    return prisma.booking.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        event: { select: { id: true, title: true, date: true, location: true } },
      },
    });
  }

  async countAdmin(filter: AdminBookingFilter): Promise<number> {
    return prisma.booking.count({ where: buildAdminWhere(filter) });
  }
}

function buildAdminWhere(filter: AdminBookingFilter): Prisma.BookingWhereInput {
  const where: Prisma.BookingWhereInput = {};

  if (filter.eventId) where.eventId = filter.eventId;
  if (filter.status === "CONFIRMED" || filter.status === "CANCELLED") {
    where.status = filter.status;
  }

  return where;
}
