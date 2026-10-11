import type { FastifyRequest, FastifyReply } from "fastify";
import type { OrganizerServiceContract } from "../../types/contracts.js";
import { sendDomainError } from "../../lib/http-errors.js";
import type { z } from "zod";
import { organizerRequestListQuerySchema } from "./organizer.schema.js";
import type {
  submitOrganizerRequestBodySchema,
  reviewOrganizerRequestBodySchema,
  organizerRequestIdParamSchema,
  organizerUserIdParamSchema,
} from "./organizer.schema.js";

export class OrganizerController {
  constructor(private service: OrganizerServiceContract) {}

  submit = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as z.infer<typeof submitOrganizerRequestBodySchema>;
    const userId = request.user!.id;
    try {
      const result = await this.service.submit(userId, body.message);
      return reply.status(201).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  myRequest = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user!.id;
    const result = await this.service.myRequest(userId);
    if (!result) {
      return reply.status(404).send({
        statusCode: 404,
        code: "ORGANIZER_REQUEST_NOT_FOUND",
        error: "Not Found",
        message: "Заявку на роль організатора не знайдено",
      });
    }
    return reply.status(200).send(result);
  };

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    // Re-validate with zod: route-level JSON-Schema validation cannot
    // enforce the pagination refinements the same way, so parse here
    // (ZodError → 400) exactly like the admin bookings list path.
    try {
      const query = organizerRequestListQuerySchema.parse(request.query);
      const result = await this.service.list(query);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  review = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof organizerRequestIdParamSchema>;
    const body = request.body as z.infer<typeof reviewOrganizerRequestBodySchema>;
    const reviewerId = request.user!.id;
    try {
      const result = await this.service.review(
        id,
        body.decision,
        body.reason,
        reviewerId,
      );
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  demote = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as z.infer<typeof organizerUserIdParamSchema>;
    try {
      const result = await this.service.demote(userId);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };
}
