import type { FastifyRequest, FastifyReply } from "fastify";
import type { CategoriesServiceContract } from "../../types/contracts.js";
import type { CategoryError } from "./categories.service.js";
import type { z } from "zod";
import type {
  createCategoryBodySchema,
  updateCategoryBodySchema,
  categoryIdParamSchema,
} from "./categories.schema.js";

export class CategoriesController {
  constructor(private service: CategoriesServiceContract) {}

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    const isAdmin = request.user?.role === "ADMIN";
    const result = await this.service.list(isAdmin);
    return reply.status(200).send(result);
  };

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as z.infer<typeof createCategoryBodySchema>;
    try {
      const category = await this.service.create(body);
      return reply.status(201).send(category);
    } catch (err) {
      return mapCategoryError(reply, err);
    }
  };

  update = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof categoryIdParamSchema>;
    const body = request.body as z.infer<typeof updateCategoryBodySchema>;
    try {
      const category = await this.service.update(id, body);
      if (!category) {
        return reply.status(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "Category not found",
        });
      }
      return reply.status(200).send(category);
    } catch (err) {
      return mapCategoryError(reply, err);
    }
  };

  delete = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as z.infer<typeof categoryIdParamSchema>;
    try {
      const deleted = await this.service.delete(id);
      if (!deleted) {
        return reply.status(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "Category not found",
        });
      }
      return reply.status(200).send({ message: "Category deleted" });
    } catch (err) {
      return mapCategoryError(reply, err);
    }
  };
}

function mapCategoryError(reply: FastifyReply, err: unknown) {
  if (err instanceof Error && "statusCode" in err) {
    const ce = err as CategoryError;
    return reply.status(ce.statusCode).send({
      statusCode: ce.statusCode,
      error: getErrorLabel(ce.statusCode),
      message: ce.message,
      ...(ce.code ? { code: ce.code } : {}),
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
