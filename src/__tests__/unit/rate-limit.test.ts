import { describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.mock("../../config/env.js", () => ({ env: { NODE_ENV: "development" } }));

import { registerRateLimit } from "../../plugins/rate-limit.js";
import { registerErrorHandler } from "../../plugins/error-handler.js";

describe("rate limiting", () => {
  it("responds with 429 and a stable code instead of a server error", async () => {
    const app = Fastify();
    registerErrorHandler(app);
    await registerRateLimit(app);
    app.get("/ping", async () => ({ ok: true }));

    let last = await app.inject({ method: "GET", url: "/ping" });
    expect(last.statusCode).toBe(200);
    for (let i = 0; i < 100; i += 1) {
      last = await app.inject({ method: "GET", url: "/ping" });
    }

    expect(last.statusCode).toBe(429);
    expect(last.json()).toMatchObject({
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
    });
    await app.close();
  });
});

describe("login rate-limit key", () => {
  it("separates accounts behind one address and ignores email case", async () => {
    const { loginRateLimitKey } = await import("../../modules/auth/auth.routes.js");
    const request = (email: unknown) =>
      ({ ip: "10.0.0.1", body: { email } }) as unknown as Parameters<
        typeof loginRateLimitKey
      >[0];

    expect(loginRateLimitKey(request("Anna@Example.com "))).toBe(
      "10.0.0.1:anna@example.com",
    );
    expect(loginRateLimitKey(request("bob@example.com"))).not.toBe(
      loginRateLimitKey(request("anna@example.com")),
    );
    expect(loginRateLimitKey(request(undefined))).toBe("10.0.0.1:");
  });
});
