import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { EventsController } from "./events.controller.js";
import type { EventsServiceContract } from "../../types/contracts.js";
import {
  createEventBodySchema,
  createEventResponseSchema,
  updateEventBodySchema,
  suspendEventBodySchema,
  eventListQuerySchema,
  eventListResponseSchema,
  eventResponseSchema,
  eventIdParamSchema,
} from "./events.schema.js";
import { toJsonSchema } from "../../lib/schema-helper.js";
import { authorize } from "../../middleware/authorize.js";

type AuthenticateHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

export async function eventsRoutes(
  app: FastifyInstance,
  prefix: string,
  service: EventsServiceContract,
  authenticate: AuthenticateHandler,
  optionalAuthenticate: AuthenticateHandler,
): Promise<void> {
  const controller = new EventsController(service);

  app.get(
    `${prefix}/events`,
    {
      schema: {
        tags: ["Events"],
        description:
          "List events with pagination and filtering (public sees future published events only; admins may filter by status)",
        querystring: toJsonSchema(eventListQuerySchema),
        response: { 200: toJsonSchema(eventListResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [optionalAuthenticate],
    },
    controller.list,
  );

  app.get(
    `${prefix}/events/:id`,
    {
      schema: {
        tags: ["Events"],
        description:
          "Get event details by ID (non-published events are visible to admins and to the owning organizer only)",
        params: toJsonSchema(eventIdParamSchema),
        response: { 200: toJsonSchema(eventResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [optionalAuthenticate],
    },
    controller.getById,
  );

  app.post(
    `${prefix}/events`,
    {
      schema: {
        tags: ["Events"],
        description:
          "Create a new event (Admin creates platform events; Organizer creates owned events)",
        body: toJsonSchema(createEventBodySchema),
        response: { 201: toJsonSchema(createEventResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN", "ORGANIZER")],
    },
    controller.create,
  );

  app.put(
    `${prefix}/events/:id`,
    {
      schema: {
        tags: ["Events"],
        description:
          "Update an event: fields, category, or lifecycle status (DRAFT→PUBLISHED|CANCELLED|SUSPENDED; PUBLISHED→CANCELLED|SUSPENDED; SUSPENDED→PUBLISHED|DRAFT|CANCELLED; CANCELLED terminal; organizers may touch only their own events; an organizer content edit on a SUSPENDED event returns it to DRAFT while an explicit organizer status change from SUSPENDED is 409)",
        body: toJsonSchema(updateEventBodySchema),
        params: toJsonSchema(eventIdParamSchema),
        response: { 200: toJsonSchema(eventResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN", "ORGANIZER")],
    },
    controller.update,
  );

  app.post(
    `${prefix}/events/:id/suspend`,
    {
      schema: {
        tags: ["Events"],
        description:
          "Suspend any non-cancelled event with a mandatory reason; suspended events are hidden from the public list and cannot be booked (Admin only)",
        body: toJsonSchema(suspendEventBodySchema),
        params: toJsonSchema(eventIdParamSchema),
        response: { 200: toJsonSchema(eventResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.suspend,
  );

  app.delete(
    `${prefix}/events/:id`,
    {
      schema: {
        tags: ["Events"],
        description: "Delete an event (organizers may delete only their own events)",
        params: toJsonSchema(eventIdParamSchema),
        response: {
          200: {
            type: "object",
            properties: { message: { type: "string" } },
          },
        },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN", "ORGANIZER")],
    },
    controller.delete,
  );
}
