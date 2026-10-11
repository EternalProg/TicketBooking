import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { OrganizerController } from "./organizer.controller.js";
import type { OrganizerServiceContract } from "../../types/contracts.js";
import {
  submitOrganizerRequestBodySchema,
  organizerRequestResponseSchema,
  organizerRequestListQuerySchema,
  organizerRequestListResponseSchema,
  reviewOrganizerRequestBodySchema,
  organizerRequestIdParamSchema,
  organizerUserIdParamSchema,
  demoteOrganizerResponseSchema,
} from "./organizer.schema.js";
import { toJsonSchema } from "../../lib/schema-helper.js";
import { authorize } from "../../middleware/authorize.js";

type AuthenticateHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

export async function organizerRoutes(
  app: FastifyInstance,
  prefix: string,
  service: OrganizerServiceContract,
  authenticate: AuthenticateHandler,
): Promise<void> {
  const controller = new OrganizerController(service);

  app.post(
    `${prefix}/me/organizer-request`,
    {
      schema: {
        tags: ["Organizers"],
        description:
          "Submit an application for the organizer role (USER only; one pending request per user)",
        body: toJsonSchema(submitOrganizerRequestBodySchema),
        response: { 201: toJsonSchema(organizerRequestResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.submit,
  );

  app.get(
    `${prefix}/me/organizer-request`,
    {
      schema: {
        tags: ["Organizers"],
        description: "Get the current user's latest organizer application status",
        response: { 200: toJsonSchema(organizerRequestResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate],
    },
    controller.myRequest,
  );

  app.get(
    `${prefix}/admin/organizer-requests`,
    {
      schema: {
        tags: ["Organizers"],
        description:
          "List organizer applications with pagination and optional status filter (Admin only)",
        querystring: toJsonSchema(organizerRequestListQuerySchema),
        response: { 200: toJsonSchema(organizerRequestListResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.list,
  );

  app.patch(
    `${prefix}/admin/organizer-requests/:id`,
    {
      schema: {
        tags: ["Organizers"],
        description:
          "Approve (promotes the applicant to ORGANIZER) or reject (reason required) an application (Admin only)",
        body: toJsonSchema(reviewOrganizerRequestBodySchema),
        params: toJsonSchema(organizerRequestIdParamSchema),
        response: { 200: toJsonSchema(organizerRequestResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.review,
  );

  app.post(
    `${prefix}/admin/organizers/:userId/demote`,
    {
      schema: {
        tags: ["Organizers"],
        description:
          "Demote an organizer back to USER; their active events become suspended (Admin only)",
        params: toJsonSchema(organizerUserIdParamSchema),
        response: { 200: toJsonSchema(demoteOrganizerResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.demote,
  );
}
