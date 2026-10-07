import type { FastifyRequest, FastifyReply } from "fastify";
import type { AdminServiceContract } from "../../types/contracts.js";
import { sendDomainError } from "../../lib/http-errors.js";
import {
  eventReportQuerySchema,
  monthlyQuerySchema,
  summaryQuerySchema,
} from "./admin.schema.js";

export class AdminController {
  constructor(private service: AdminServiceContract) {}

  stats = async (_request: FastifyRequest, reply: FastifyReply) => {
    const stats = await this.service.getStats();
    return reply.status(200).send(stats);
  };

  summary = async (request: FastifyRequest, reply: FastifyReply) => {
    // Re-validate with zod: route-level JSON-Schema validation cannot enforce
    // the dateFrom<=dateTo refinement, so parse here inside the try so that
    // ZodError maps to the same stable-code 400 shape as service errors.
    try {
      const query = summaryQuerySchema.parse(request.query);
      const result = await this.service.getSummary(query);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  eventReport = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const query = eventReportQuerySchema.parse(request.query);
      const result = await this.service.getEventReport(query);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  categoryReport = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const result = await this.service.getCategoryReport();
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  monthlyReport = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const query = monthlyQuerySchema.parse(request.query);
      const result = await this.service.getMonthlyReport(query);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  demandReport = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const result = await this.service.getDemandReport();
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };
}
