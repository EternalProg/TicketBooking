import type { Prisma } from "../generated/prisma/client.js";

// Structural type of the interactive-transaction client handed to
// BookingRepository.transaction() callbacks. Type-only: services use it
// without importing Prisma themselves.
export type PrismaTransactionClient = Prisma.TransactionClient;

export type { Prisma };
