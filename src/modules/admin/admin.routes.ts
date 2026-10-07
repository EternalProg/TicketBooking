import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AdminController } from "./admin.controller.js";
import type { AdminServiceContract } from "../../types/contracts.js";
import {
  categoryReportResponseSchema,
  demandReportResponseSchema,
  eventReportQuerySchema,
  eventReportResponseSchema,
  monthlyQuerySchema,
  monthlyReportResponseSchema,
  statsResponseSchema,
  summaryQuerySchema,
  summaryResponseSchema,
} from "./admin.schema.js";
import { toJsonSchema } from "../../lib/schema-helper.js";
import { authorize } from "../../middleware/authorize.js";

type AuthenticateHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

export async function adminRoutes(
  app: FastifyInstance,
  prefix: string,
  service: AdminServiceContract,
  authenticate: AuthenticateHandler,
): Promise<void> {
  const controller = new AdminController(service);

  app.get(
    `${prefix}/admin/stats`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get system statistics (Admin only)",
        response: { 200: toJsonSchema(statsResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.stats,
  );

  app.get(
    `${prefix}/admin/reports/summary`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get summary report with tickets sold and revenue (Admin only)",
        querystring: toJsonSchema(summaryQuerySchema),
        response: { 200: toJsonSchema(summaryResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.summary,
  );

  app.get(
    `${prefix}/admin/reports/events`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get per-event occupancy, revenue and bookings report (Admin only)",
        querystring: toJsonSchema(eventReportQuerySchema),
        response: { 200: toJsonSchema(eventReportResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.eventReport,
  );

  app.get(
    `${prefix}/admin/reports/categories`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get per-category popularity report (Admin only)",
        response: { 200: toJsonSchema(categoryReportResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.categoryReport,
  );

  app.get(
    `${prefix}/admin/reports/monthly`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get monthly booking activity report (Admin only)",
        querystring: toJsonSchema(monthlyQuerySchema),
        response: { 200: toJsonSchema(monthlyReportResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.monthlyReport,
  );

  app.get(
    `${prefix}/admin/reports/demand`,
    {
      schema: {
        tags: ["Admin"],
        description: "Get high/low demand event lists by occupancy (Admin only)",
        response: { 200: toJsonSchema(demandReportResponseSchema) },
        security: [{ bearerAuth: [] }],
      },
      preHandler: [authenticate, authorize("ADMIN")],
    },
    controller.demandReport,
  );
}
