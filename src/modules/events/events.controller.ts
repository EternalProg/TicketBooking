import type { FastifyRequest, FastifyReply } from "fastify";
import type { EventsServiceContract } from "../../types/contracts.js";
import { sendDomainError } from "../../lib/http-errors.js";
import type { z } from "zod";
import { eventListQuerySchema } from "./events.schema.js";
import type {
  createEventBodySchema,
  updateEventBodySchema,
  suspendEventBodySchema,
  eventIdParamSchema,
} from "./events.schema.js";

export class EventsController {
  constructor(private service: EventsServiceContract) {}

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    // Re-validate with zod: route-level JSON-Schema validation cannot
    // enforce the dateFrom<=dateTo / minPrice<=maxPrice refinements, so parse
    // here (ZodError → 400). New discovery params (price range, availability,
    // sort, order) are covered by this same parse call.
    const query = eventListQuerySchema.parse(request.query);
    const isAdmin = request.user?.role === "ADMIN";
    // Owner-scoped listing: organizers pass their identity so the service can
    // narrow the list to owned rows (all statuses); admins keep full access,
    // guests/USERs keep the public predicate. Note request.user is null (not
    // undefined) for anonymous callers — use a truthiness check.
    const requester = request.user
      ? { userId: request.user.id, role: request.user.role }
      : undefined;
    try {
      const result = await this.service.list({ ...query, isAdmin, requester });
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  getById = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const isAdmin = request.user?.role === "ADMIN";
    const event = await this.service.getById(id, isAdmin, request.user?.id);
    if (!event) {
      return reply.status(404).send({
        statusCode: 404,
        error: "Not Found",
        message: "Event not found",
      });
    }
    return reply.status(200).send(event);
  };

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as z.infer<typeof createEventBodySchema>;
    const userId = request.user!.id;
    const role = request.user!.role;
    try {
      const event = await this.service.create(
        {
          ...body,
          createdById: userId,
        },
        { userId, role },
      );
      return reply.status(201).send(event);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  update = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const body = request.body as z.infer<typeof updateEventBodySchema>;
    const userId = request.user!.id;
    const role = request.user!.role;
    try {
      const event = await this.service.update(id, body, { userId, role });
      if (!event) {
        return reply.status(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "Event not found",
        });
      }
      return reply.status(200).send(event);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  delete = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const userId = request.user!.id;
    const role = request.user!.role;
    try {
      const deleted = await this.service.delete(id, { userId, role });
      if (!deleted) {
        return reply.status(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "Event not found",
        });
      }
      return reply.status(200).send({ message: "Event deleted" });
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  suspend = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const body = request.body as z.infer<typeof suspendEventBodySchema>;
    try {
      const event = await this.service.suspend(id, body.reason);
      if (!event) {
        return reply.status(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "Event not found",
        });
      }
      return reply.status(200).send(event);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };
}
