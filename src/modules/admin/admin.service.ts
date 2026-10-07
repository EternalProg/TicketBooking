import { AppError } from "../../domain/errors.js";
import {
  HIGH_OCCUPANCY_THRESHOLD,
  LOW_OCCUPANCY_THRESHOLD,
  bucketByMonth,
  demandBand,
  occupancy,
} from "../../domain/reporting.js";
import type { ReportRepository } from "../../repositories/report.repository.js";
import type {
  AdminServiceContract,
  CategoryReportRow,
  DemandReport,
  EventReport,
  EventReportRow,
  MonthlyReportRow,
  ReportSort,
  SummaryReport,
} from "../../types/contracts.js";

const REPORT_SORTS: readonly ReportSort[] = ["occupancy", "revenue", "bookings"];

export class AdminService implements AdminServiceContract {
  constructor(private reports: ReportRepository) {}

  async getStats() {
    return this.reports.getStats();
  }

  async getSummary(params: {
    dateFrom?: string;
    dateTo?: string;
  }): Promise<SummaryReport> {
    const { from, to } = parseDateRange(params.dateFrom, params.dateTo);
    const [stats, rows] = await Promise.all([
      this.reports.getStats(),
      this.reports.confirmedBookingsInRange(from, to),
    ]);

    // Range filters booking-derived metrics only; global totals stay unfiltered.
    // Cancelled bookings never contribute to ticketsSold/revenue (CONFIRMED rows only).
    const ticketsSold = rows.reduce((sum, row) => sum + row.quantity, 0);
    const totalRevenue = rows.reduce((sum, row) => sum + row.totalPrice, 0);

    return {
      totalUsers: stats.totalUsers,
      totalEvents: stats.totalEvents,
      totalBookings: stats.totalBookings,
      confirmedBookings: stats.confirmedBookings,
      cancelledBookings: stats.cancelledBookings,
      ticketsSold,
      totalRevenue,
    };
  }

  async getEventReport(params: {
    page: number;
    limit: number;
    sort: ReportSort;
  }): Promise<EventReport> {
    if (!Number.isInteger(params.page) || params.page < 1) {
      throw new AppError(
        "Параметр page має бути цілим числом не менше 1",
        400,
        "REPORT_PAGE_INVALID",
      );
    }
    if (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100) {
      throw new AppError(
        "Параметр limit має бути цілим числом від 1 до 100",
        400,
        "REPORT_LIMIT_INVALID",
      );
    }
    if (!REPORT_SORTS.includes(params.sort)) {
      throw new AppError(
        "Параметр sort має бути одним із: occupancy, revenue, bookings",
        400,
        "REPORT_SORT_INVALID",
      );
    }

    const events = await this.reports.eventsWithConfirmedSums();
    const rows: EventReportRow[] = events.map((event) => ({
      eventId: event.id,
      title: event.title,
      date: event.date.toISOString(),
      category: { ...event.category },
      totalTickets: event.totalTickets,
      bookings: event.bookings,
      soldTickets: event.soldTickets,
      revenue: event.revenue,
      occupancy: occupancy(event.soldTickets, event.totalTickets),
    }));

    const bySort: Record<ReportSort, (row: EventReportRow) => number> = {
      occupancy: (row) => row.occupancy,
      revenue: (row) => row.revenue,
      bookings: (row) => row.bookings,
    };
    const key = bySort[params.sort];
    rows.sort((left, right) => {
      const diff = key(right) - key(left);
      if (diff !== 0) return diff;
      // Deterministic tie-breakers.
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      return left.eventId.localeCompare(right.eventId);
    });

    const total = rows.length;
    const skip = (params.page - 1) * params.limit;
    return {
      data: rows.slice(skip, skip + params.limit),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async getCategoryReport(): Promise<CategoryReportRow[]> {
    const [events, categories] = await Promise.all([
      this.reports.eventsWithConfirmedSums(),
      this.reports.categoryList(),
    ]);

    const rollup = new Map<string, CategoryReportRow>();
    for (const category of categories) {
      rollup.set(category.id, {
        categoryId: category.id,
        name: category.name,
        slug: category.slug,
        events: 0,
        bookings: 0,
        tickets: 0,
        revenue: 0,
      });
    }
    for (const event of events) {
      let entry = rollup.get(event.category.id);
      if (!entry) {
        entry = {
          categoryId: event.category.id,
          name: event.category.name,
          slug: event.category.slug,
          events: 0,
          bookings: 0,
          tickets: 0,
          revenue: 0,
        };
        rollup.set(event.category.id, entry);
      }
      entry.events += 1;
      entry.bookings += event.bookings;
      entry.tickets += event.soldTickets;
      entry.revenue += event.revenue;
    }

    return [...rollup.values()].sort((left, right) => {
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      return left.name.localeCompare(right.name);
    });
  }

  async getMonthlyReport(params: { months: number }): Promise<MonthlyReportRow[]> {
    if (!Number.isInteger(params.months) || params.months < 1 || params.months > 24) {
      throw new AppError(
        "Параметр months має бути цілим числом від 1 до 24",
        400,
        "REPORT_MONTHS_INVALID",
      );
    }
    const rows = await this.reports.confirmedBookingsInRange();
    return bucketByMonth(rows, params.months);
  }

  async getDemandReport(): Promise<DemandReport> {
    const events = await this.reports.eventsWithConfirmedSums();
    const rows: EventReportRow[] = events.map((event) => ({
      eventId: event.id,
      title: event.title,
      date: event.date.toISOString(),
      category: { ...event.category },
      totalTickets: event.totalTickets,
      bookings: event.bookings,
      soldTickets: event.soldTickets,
      revenue: event.revenue,
      occupancy: occupancy(event.soldTickets, event.totalTickets),
    }));
    const high = rows
      .filter((row) => demandBand(row.occupancy) === "HIGH")
      .sort((left, right) => right.occupancy - left.occupancy);
    const low = rows
      .filter((row) => demandBand(row.occupancy) === "LOW")
      .sort((left, right) => left.occupancy - right.occupancy);
    return {
      high,
      low,
      thresholds: { high: HIGH_OCCUPANCY_THRESHOLD, low: LOW_OCCUPANCY_THRESHOLD },
    };
  }
}

function parseDateRange(dateFrom?: string, dateTo?: string): { from?: Date; to?: Date } {
  const from = dateFrom !== undefined ? new Date(dateFrom) : undefined;
  const to = dateTo !== undefined ? new Date(dateTo) : undefined;
  if (
    (from !== undefined && Number.isNaN(from.getTime())) ||
    (to !== undefined && Number.isNaN(to.getTime()))
  ) {
    throw new AppError(
      "Невірний формат дати: очікується ISO datetime",
      400,
      "REPORT_DATE_INVALID",
    );
  }
  if (from !== undefined && to !== undefined && from.getTime() > to.getTime()) {
    throw new AppError(
      "dateFrom має бути не пізніше за dateTo",
      400,
      "REPORT_DATE_RANGE_INVALID",
    );
  }
  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  };
}
