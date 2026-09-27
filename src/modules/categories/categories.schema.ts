import { z } from "zod";

export const categoryResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const categoryListResponseSchema = z.array(categoryResponseSchema);

export const createCategoryBodySchema = z.object({
  name: z.string().min(1, "Назва категорії обов'язкова").max(100),
  slug: z
    .string()
    .min(1)
    .max(60)
    .regex(
      /^[a-z0-9-]+$/,
      "Slug може містити лише малі латинські літери, цифри та дефіс",
    ),
});

export const updateCategoryBodySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
});

export const categoryIdParamSchema = z.object({
  id: z.string(),
});
