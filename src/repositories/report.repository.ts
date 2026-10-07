import { prisma } from "../lib/prisma.js";

export interface AdminStats {
  totalUsers: number;
  totalEvents: number;
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  totalRevenue: number;
}

export interface EventConfirmedSums {
  id: string;
  title: string;
  date: Date;
  totalTickets: number;
  category: { id: string; name: string; slug: string };
  // Plain aggregates over CONFIRMED bookings only (no business math here).
  bookings: number;
  soldTickets: number;
  revenue: number;
}

export interface ConfirmedBookingRow {
  eventId: string;
  createdAt: Date;
  quantity: number;
  totalPrice: number;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

export interface ReportRepository {
  getStats(): Promise<AdminStats>;
  eventsWithConfirmedSums(): Promise<EventConfirmedSums[]>;
  confirmedBookingsInRange(
    dateFrom?: Date,
    dateTo?: Date,
  ): Promise<ConfirmedBookingRow[]>;
  categoryList(): Promise<CategoryItem[]>;
}

export class PrismaReportRepository implements ReportRepository {
  async getStats() {
    const [
      totalUsers,
      totalEvents,
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      revenueResult,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.event.count(),
      prisma.booking.count(),
      prisma.booking.count({ where: { status: "CONFIRMED" } }),
      prisma.booking.count({ where: { status: "CANCELLED" } }),
      prisma.booking.aggregate({
        _sum: { totalPrice: true },
        where: { status: "CONFIRMED" },
      }),
    ]);

    return {
      totalUsers,
      totalEvents,
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      totalRevenue: Number(revenueResult._sum.totalPrice ?? 0),
    };
  }

  async eventsWithConfirmedSums(): Promise<EventConfirmedSums[]> {
    const [events, sums] = await Promise.all([
      prisma.event.findMany({
        select: {
          id: true,
          title: true,
          date: true,
          totalTickets: true,
          category: { select: { id: true, name: true, slug: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.booking.groupBy({
        by: ["eventId"],
        where: { status: "CONFIRMED" },
        _count: { _all: true },
        _sum: { quantity: true, totalPrice: true },
      }),
    ]);

    const sumsByEvent = new Map(
      sums.map((row) => [
        row.eventId,
        {
          bookings: row._count._all,
          soldTickets: row._sum.quantity ?? 0,
          revenue: Number(row._sum.totalPrice ?? 0),
        },
      ]),
    );

    return events.map((event) => {
      const sums = sumsByEvent.get(event.id) ?? {
        bookings: 0,
        soldTickets: 0,
        revenue: 0,
      };
      return {
        id: event.id,
        title: event.title,
        date: event.date,
        totalTickets: event.totalTickets,
        category: { ...event.category },
        bookings: sums.bookings,
        soldTickets: sums.soldTickets,
        revenue: sums.revenue,
      };
    });
  }

  async confirmedBookingsInRange(
    dateFrom?: Date,
    dateTo?: Date,
  ): Promise<ConfirmedBookingRow[]> {
    const rows = await prisma.booking.findMany({
      where: {
        status: "CONFIRMED",
        ...(dateFrom !== undefined || dateTo !== undefined
          ? {
              createdAt: {
                ...(dateFrom !== undefined ? { gte: dateFrom } : {}),
                ...(dateTo !== undefined ? { lte: dateTo } : {}),
              },
            }
          : {}),
      },
      select: {
        eventId: true,
        createdAt: true,
        quantity: true,
        totalPrice: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return rows.map((row) => ({
      eventId: row.eventId,
      createdAt: row.createdAt,
      quantity: row.quantity,
      totalPrice: Number(row.totalPrice),
    }));
  }

  async categoryList(): Promise<CategoryItem[]> {
    return prisma.category.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    });
  }
}
