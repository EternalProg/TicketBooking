import { z } from "zod";
import { eventResponseSchema } from "../events/events.schema.js";

export const recommendationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(6),
  strategy: z.enum(["auto", "personalized", "popularity", "upcoming"]).default("auto"),
});

export const scoreComponentsSchema = z.object({
  interestCategoryMatch: z.number(),
  historyAffinity: z.number(),
  textSimilarity: z.number(),
  popularity: z.number(),
  dateProximity: z.number(),
  capacityRatio: z.number(),
});

export const recommendationItemSchema = z.object({
  event: eventResponseSchema,
  score: z.number(),
  components: scoreComponentsSchema,
  reasons: z.array(z.string()).min(1).max(3),
});

export const recommendationsResponseSchema = z.object({
  data: z.array(recommendationItemSchema),
  strategy: z.enum(["personalized", "popularity", "upcoming"]),
});

export const interestsResponseSchema = z.object({
  categoryIds: z.array(z.string()),
  keywords: z.string().nullable(),
});

export const setInterestsBodySchema = z.object({
  categoryIds: z.array(z.string()).max(50),
});

export const setPreferencesBodySchema = z.object({
  keywords: z.string().max(500),
});
