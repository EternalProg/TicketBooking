import { z } from "zod";

export const eventStatusSchema = z.enum(["DRAFT", "PUBLISHED", "CANCELLED", "SUSPENDED"]);

export const eventCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
});

export const createEventBodySchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().min(1, "Description is required"),
  date: z.string().datetime({ offset: true }),
  location: z.string().min(1, "Location is required"),
  totalTickets: z.number().int().positive("Must have at least 1 ticket"),
  price: z.number().min(0, "Price cannot be negative"),
  imageUrl: z.string().url().optional(),
  categoryId: z.string().min(1, "Category is required"),
  status: eventStatusSchema.optional(),
});

export const createEventResponseSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  date: z.string(),
  location: z.string(),
  totalTickets: z.number(),
  availableTickets: z.number(),
  price: z.number(),
  imageUrl: z.string().nullable(),
  status: eventStatusSchema,
  suspendReason: z.string().nullable(),
  organizerId: z.string().nullable(),
  category: eventCategorySchema,
  createdBy: z.object({
    id: z.string(),
    name: z.string(),
  }),
  createdAt: z.string(),
  soldTickets: z.number(),
  occupancy: z.number(),
});

export const updateEventBodySchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  date: z.string().datetime({ offset: true }).optional(),
  location: z.string().min(1).optional(),
  totalTickets: z.number().int().positive().optional(),
  price: z.number().min(0).optional(),
  imageUrl: z.string().url().optional().nullable(),
  categoryId: z.string().min(1).optional(),
  status: eventStatusSchema.optional(),
});

export const eventResponseSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  date: z.string(),
  location: z.string(),
  totalTickets: z.number(),
  availableTickets: z.number(),
  price: z.number(),
  imageUrl: z.string().nullable(),
  status: eventStatusSchema,
  suspendReason: z.string().nullable(),
  organizerId: z.string().nullable(),
  category: eventCategorySchema,
  createdBy: z.object({
    id: z.string(),
    name: z.string(),
  }),
  createdAt: z.string(),
  soldTickets: z.number(),
  occupancy: z.number(),
});

export const eventListQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(10),
    category: z.string().optional(),
    search: z.string().optional(),
    dateFrom: z.string().datetime({ offset: true }).optional(),
    dateTo: z.string().datetime({ offset: true }).optional(),
    status: eventStatusSchema.optional(),
    minPrice: z.coerce.number().min(0, "minPrice cannot be negative").optional(),
    maxPrice: z.coerce.number().min(0, "maxPrice cannot be negative").optional(),
    availability: z.enum(["available", "sold-out"]).optional(),
    sort: z.enum(["date", "price", "popularity", "availability"]).optional(),
    order: z.enum(["asc", "desc"]).default("asc"),
    scope: z.enum(["public", "own"]).optional(),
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
  )
  .refine(
    (data) => {
      if (data.minPrice !== undefined && data.maxPrice !== undefined) {
        return data.minPrice <= data.maxPrice;
      }
      return true;
    },
    {
      message: "minPrice must be less than or equal to maxPrice",
      path: ["minPrice"],
    },
  );

export const eventListResponseSchema = z.object({
  data: z.array(eventResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export const eventIdParamSchema = z.object({
  id: z.string(),
});

export const suspendEventBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Причина призупинення обов'язкова")
    .max(500, "Причина призупинення має містити не більше 500 символів"),
});
