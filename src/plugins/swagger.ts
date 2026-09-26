import type { FastifyInstance } from "fastify";
import swaggerPlugin from "@fastify/swagger";
import swaggerUiPlugin from "@fastify/swagger-ui";
import { env } from "../config/env.js";
import { SWAGGER_PATH } from "../config/constants.js";

export async function registerSwagger(app: FastifyInstance): Promise<void> {
  await app.register(swaggerPlugin, {
    openapi: {
      info: {
        title: "Ticket Booking API",
        description: "Server-side API for booking tickets to public events",
        version: "1.0.0",
        contact: {
          name: "Ticket Booking Support",
        },
      },
      servers: [
        {
          url: `http://localhost:${env.PORT}`,
          description: "Development server",
        },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
          },
        },
      },
    },
  });

  await app.register(swaggerUiPlugin, {
    routePrefix: SWAGGER_PATH,
    uiConfig: {
      docExpansion: "list",
      deepLinking: true,
    },
  });
}
