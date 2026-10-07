import type { FastifyReply } from "fastify";
import { ZodError } from "zod";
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
  if (err instanceof ZodError) {
    // Map controller-level zod validation failures to the same stable-code
    // error shape as service (AppError) failures.
    return reply.status(400).send({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      error: getErrorLabel(400),
      message: err.issues[0]?.message ?? "Request validation failed",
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
