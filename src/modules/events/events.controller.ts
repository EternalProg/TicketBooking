import type { FastifyRequest, FastifyReply } from "fastify";
import type { EventsServiceContract } from "../../types/contracts.js";
import type { EventError } from "./events.service.js";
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
    // enforce the dateFrom<=dateTo refinement, so parse here (ZodError → 400).
    const query = eventListQuerySchema.parse(request.query);
    const isAdmin = request.user?.role === "ADMIN";
    try {
      const result = await this.service.list({ ...query, isAdmin });
      return reply.status(200).send(result);
    } catch (err) {
      return mapEventError(reply, err);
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
      return mapEventError(reply, err);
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
      return mapEventError(reply, err);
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
      return mapEventError(reply, err);
    }
  };
}

function mapEventError(reply: FastifyReply, err: unknown) {
  if (err instanceof Error && "statusCode" in err) {
    const ee = err as EventError;
    return reply.status(ee.statusCode).send({
      statusCode: ee.statusCode,
      error: getErrorLabel(ee.statusCode),
      message: ee.message,
      ...(ee.code ? { code: ee.code } : {}),
    });
  }
  throw err;
}

function getErrorLabel(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return "Bad Request";
    case 403:
      return "Forbidden";
    case 404:
      return "Not Found";
    case 409:
      return "Conflict";
    default:
      return "Error";
  }
}
