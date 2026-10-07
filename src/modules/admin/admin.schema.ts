import { z } from "zod";

export const statsResponseSchema = z.object({
  totalUsers: z.number(),
  totalEvents: z.number(),
  totalBookings: z.number(),
  confirmedBookings: z.number(),
  cancelledBookings: z.number(),
  totalRevenue: z.number(),
});

export const summaryQuerySchema = z
  .object({
    dateFrom: z.string().datetime({ offset: true }).optional(),
    dateTo: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (data) => {
      if (data.dateFrom && data.dateTo) {
        return new Date(data.dateFrom).getTime() <= new Date(data.dateTo).getTime();
      }
      return true;
    },
    {
      message: "dateFrom must be less than or equal to dateTo",
      path: ["dateFrom"],
    },
  );

export const summaryResponseSchema = z.object({
  totalUsers: z.number(),
  totalEvents: z.number(),
  totalBookings: z.number(),
  confirmedBookings: z.number(),
  cancelledBookings: z.number(),
  ticketsSold: z.number(),
  totalRevenue: z.number(),
});

export const reportSortSchema = z.enum(["occupancy", "revenue", "bookings"]);

export const eventReportQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
  sort: reportSortSchema.default("occupancy"),
});

export const eventReportRowSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  date: z.string(),
  category: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
  }),
  totalTickets: z.number(),
  bookings: z.number(),
  soldTickets: z.number(),
  revenue: z.number(),
  occupancy: z.number(),
});

export const eventReportResponseSchema = z.object({
  data: z.array(eventReportRowSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export const categoryReportResponseSchema = z.array(
  z.object({
    categoryId: z.string(),
    name: z.string(),
    slug: z.string(),
    events: z.number(),
    bookings: z.number(),
    tickets: z.number(),
    revenue: z.number(),
  }),
);

export const monthlyQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(12),
});

export const monthlyReportResponseSchema = z.array(
  z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    bookings: z.number(),
    tickets: z.number(),
    revenue: z.number(),
  }),
);

export const demandReportResponseSchema = z.object({
  high: z.array(eventReportRowSchema),
  low: z.array(eventReportRowSchema),
  thresholds: z.object({
    high: z.number(),
    low: z.number(),
  }),
});
