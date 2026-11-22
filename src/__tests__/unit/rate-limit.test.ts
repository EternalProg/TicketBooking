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
