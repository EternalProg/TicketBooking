import type { FastifyRequest, FastifyReply } from "fastify";
import type { EventsServiceContract } from "../../types/contracts.js";
import { sendDomainError } from "../../lib/http-errors.js";
import type { z } from "zod";
import { eventListQuerySchema } from "./events.schema.js";
import type {
  createEventBodySchema,
  updateEventBodySchema,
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
    try {
      const result = await this.service.list({ ...query, isAdmin });
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  getById = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const isAdmin = request.user?.role === "ADMIN";
    const event = await this.service.getById(id, isAdmin);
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
    try {
      const event = await this.service.create({
        ...body,
        createdById: userId,
      });
      return reply.status(201).send(event);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  update = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof eventIdParamSchema>;
    const body = request.body as z.infer<typeof updateEventBodySchema>;
    try {
      const event = await this.service.update(id, body);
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
    try {
      const deleted = await this.service.delete(id);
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
}
