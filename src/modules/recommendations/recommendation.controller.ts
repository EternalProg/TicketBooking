import type { FastifyRequest, FastifyReply } from "fastify";
import type { RecommendationServiceContract } from "../../types/contracts.js";
import { sendDomainError } from "../../lib/http-errors.js";
import {
  recommendationsQuerySchema,
  setInterestsBodySchema,
  setPreferencesBodySchema,
} from "./recommendation.schema.js";

export class RecommendationController {
  constructor(private service: RecommendationServiceContract) {}

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = recommendationsQuerySchema.parse(request.query);
    const userId = request.user!.id;
    try {
      const result = await this.service.getRecommendations(
        userId,
        query.limit,
        query.strategy,
      );
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  getInterests = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user!.id;
    try {
      const result = await this.service.getInterests(userId);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  setInterests = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = setInterestsBodySchema.parse(request.body);
    const userId = request.user!.id;
    try {
      await this.service.setInterests(userId, body.categoryIds);
      const interests = await this.service.getInterests(userId);
      return reply.status(200).send(interests);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };

  setPreferences = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = setPreferencesBodySchema.parse(request.body);
    const userId = request.user!.id;
    try {
      const result = await this.service.setPreferences(userId, body.keywords);
      return reply.status(200).send(result);
    } catch (err) {
      return sendDomainError(reply, err);
    }
  };
}
