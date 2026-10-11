import { z } from "zod";

export const organizerRequestStatusSchema = z.enum(["PENDING", "APPROVED", "REJECTED"]);

export const submitOrganizerRequestBodySchema = z.object({
  message: z
    .string()
    .trim()
    .max(500, "Мотивація має містити не більше 500 символів")
    .optional(),
});

export const organizerRequestResponseSchema = z.object({
  id: z.string(),
  userId: z.string(),
  status: organizerRequestStatusSchema,
  message: z.string().nullable(),
  reason: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});

export const organizerRequestDetailResponseSchema = organizerRequestResponseSchema.extend(
  {
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
    }),
  },
);

export const organizerRequestListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
  status: organizerRequestStatusSchema.optional(),
});

export const organizerRequestListResponseSchema = z.object({
  data: z.array(organizerRequestDetailResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export const reviewOrganizerRequestBodySchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z
    .string()
    .trim()
    .max(500, "Причина рішення має містити не більше 500 символів")
    .optional(),
});

export const organizerRequestIdParamSchema = z.object({
  id: z.string().min(1, "Request ID is required"),
});

export const organizerUserIdParamSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
});

export const demoteOrganizerResponseSchema = z.object({
  userId: z.string(),
  role: z.string(),
  suspendedEvents: z.number(),
});
