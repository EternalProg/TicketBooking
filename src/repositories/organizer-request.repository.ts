import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { PrismaTransactionClient } from "./types.js";

export type OrganizerRequestRecord = Prisma.OrganizerRequestGetPayload<{
  include: { user: { select: { id: true; name: true; email: true } } };
}>;

export interface OrganizerRequestFilter {
  status?: "PENDING" | "APPROVED" | "REJECTED";
}

export interface OrganizerRequestRepository {
  transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T>;
  findLatestByUserId(userId: string): Promise<OrganizerRequestRecord | null>;
  findAdminPage(
    filter: OrganizerRequestFilter,
    skip: number,
    take: number,
  ): Promise<OrganizerRequestRecord[]>;
  countAdmin(filter: OrganizerRequestFilter): Promise<number>;
}

export class PrismaOrganizerRequestRepository implements OrganizerRequestRepository {
  transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(fn);
  }

  async findLatestByUserId(userId: string): Promise<OrganizerRequestRecord | null> {
    return prisma.organizerRequest.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async findAdminPage(
    filter: OrganizerRequestFilter,
    skip: number,
    take: number,
  ): Promise<OrganizerRequestRecord[]> {
    return prisma.organizerRequest.findMany({
      where: buildAdminWhere(filter),
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async countAdmin(filter: OrganizerRequestFilter): Promise<number> {
    return prisma.organizerRequest.count({ where: buildAdminWhere(filter) });
  }
}

function buildAdminWhere(
  filter: OrganizerRequestFilter,
): Prisma.OrganizerRequestWhereInput {
  const where: Prisma.OrganizerRequestWhereInput = {};

  if (
    filter.status === "PENDING" ||
    filter.status === "APPROVED" ||
    filter.status === "REJECTED"
  ) {
    where.status = filter.status;
  }

  return where;
}
