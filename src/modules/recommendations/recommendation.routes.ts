import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { RecommendationController } from "./recommendation.controller.js";
import type { RecommendationServiceContract } from "../../types/contracts.js";
import {
  recommendationsQuerySchema,
  recommendationsResponseSchema,
  interestsResponseSchema,
  setInterestsBodySchema,
  setPreferencesBodySchema,
} from "./recommendation.schema.js";
import { toJsonSchema } from "../../lib/schema-helper.js";

type AuthenticateHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

export async function recommendationsRoutes(
  app: FastifyInstance,
  prefix: string,
  service: RecommendationServiceContract,
  authenticate: AuthenticateHandler,
): Promise<void> {
  const controller = new RecommendationController(service);

  app.get(
    `${prefix}/recommendations`,
    {
      schema: {
        tags: ["Recommendations"],
        description:
          "Personalized event recommendations with explainable weighted scores (strategy auto-selects personalized when interests/history exist, popularity cold-start otherwise; ?strategy=upcoming forces soonest-first)",
        querystring: toJsonSchema(recommendationsQuerySchema),
        response: { 200: toJsonSchema(recommendationsResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.list,
  );

  app.get(
    `${prefix}/me/interests`,
    {
      schema: {
        tags: ["Recommendations"],
        description: "Get current user's category interests and preference keywords",
        response: { 200: toJsonSchema(interestsResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.getInterests,
  );

  app.put(
    `${prefix}/me/interests`,
    {
      schema: {
        tags: ["Recommendations"],
        description:
          "Replace current user's category interests (each id must be an active category)",
        body: toJsonSchema(setInterestsBodySchema),
        response: { 200: toJsonSchema(interestsResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.setInterests,
  );

  app.patch(
    `${prefix}/me/preferences`,
    {
      schema: {
        tags: ["Recommendations"],
        description:
          "Set current user's free-text preference keywords (max 500 chars, empty clears)",
        body: toJsonSchema(setPreferencesBodySchema),
        response: {
          200: {
            type: "object",
            properties: { keywords: { type: ["string", "null"] } },
          },
        },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.setPreferences,
  );
}
