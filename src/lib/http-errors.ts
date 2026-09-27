import type { FastifyReply } from "fastify";
import { AppError } from "../domain/errors.js";

export function sendDomainError(reply: FastifyReply, err: unknown): unknown {
  if (err instanceof AppError) {
    return reply.status(err.statusCode).send({
      statusCode: err.statusCode,
      code: err.code,
      error: getErrorLabel(err.statusCode),
      message: err.message,
    });
  }
  throw err;
}

function getErrorLabel(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return "Bad Request";
    case 401:
      return "Unauthorized";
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
