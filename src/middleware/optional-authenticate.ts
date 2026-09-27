import type { FastifyRequest, FastifyReply } from "fastify";
import type { TokenBlacklist } from "../types/contracts.js";

// Best-effort authentication for public routes that behave differently for
// admins (event list/detail, category list). It NEVER fails the request:
// missing, invalid, expired, or revoked tokens simply continue anonymously.
export function createOptionalAuthenticate(tokenBlacklist: TokenBlacklist) {
  return async function optionalAuthenticate(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    try {
      await request.jwtVerify();
    } catch {
      return;
    }

    try {
      const jti = request.user?.jti;
      if (jti && (await tokenBlacklist.isBlacklisted(jti))) {
        delete (request as { user?: unknown }).user;
      }
    } catch {
      delete (request as { user?: unknown }).user;
    }
  };
}
