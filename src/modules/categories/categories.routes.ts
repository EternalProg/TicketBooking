import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { CategoriesController } from "./categories.controller.js";
import type { CategoriesServiceContract } from "../../types/contracts.js";
import {
  createCategoryBodySchema,
  updateCategoryBodySchema,
  categoryListResponseSchema,
  categoryResponseSchema,
  categoryIdParamSchema,
} from "./categories.schema.js";
import { toJsonSchema } from "../../lib/schema-helper.js";
import { authorize } from "../../middleware/authorize.js";

type AuthenticateHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

export async function categoriesRoutes(
  app: FastifyInstance,
  prefix: string,
  service: CategoriesServiceContract,
  authenticate: AuthenticateHandler,
  optionalAuthenticate: AuthenticateHandler,
): Promise<void> {
  const controller = new CategoriesController(service);

  app.get(
    `${prefix}/categories`,
    {
      schema: {
        tags: ["Categories"],
        description:
          "List categories (public sees active only; admins see all including inactive)",
        response: { 200: toJsonSchema(categoryListResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [optionalAuthenticate],
    },
    controller.list,
  );

  app.post(
    `${prefix}/categories`,
    {
      schema: {
        tags: ["Categories"],
        description: "Create a category (Admin only; slug is immutable afterwards)",
        body: toJsonSchema(createCategoryBodySchema),
        response: { 201: toJsonSchema(categoryResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.create,
  );

  app.patch(
    `${prefix}/categories/:id`,
    {
      schema: {
        tags: ["Categories"],
        description: "Rename or activate/deactivate a category (Admin only)",
        body: toJsonSchema(updateCategoryBodySchema),
        params: toJsonSchema(categoryIdParamSchema),
        response: { 200: toJsonSchema(categoryResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.update,
  );

  app.delete(
    `${prefix}/categories/:id`,
    {
      schema: {
        tags: ["Categories"],
        description:
          "Delete a category (Admin only; blocked with 409 when events or interests reference it)",
        params: toJsonSchema(categoryIdParamSchema),
        response: {
          200: {
            type: "object",
            properties: { message: { type: "string" } },
          },
        },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.delete,
  );
}
