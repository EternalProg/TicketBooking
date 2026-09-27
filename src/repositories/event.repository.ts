import { prisma } from "../lib/prisma.js";
import {
  cacheEventList,
  getCachedEventList,
  cacheEvent,
  getCachedEvent,
} from "../lib/redis.js";
import type { Prisma, Event as EventRecord } from "../generated/prisma/client.js";
import type { EventResponse, EventStatus } from "../types/responses.js";

export type { EventRecord };

const EVENT_INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
} as const;

export interface EventListFilter {
  page: number;
  limit: number;
  categoryId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: EventStatus;
  isAdmin?: boolean;
}

export interface EventCreateData {
  title: string;
  description: string;
  date: Date;
  location: string;
  totalTickets: number;
  availableTickets: number;
  price: number;
  imageUrl: string | null;
  status: EventStatus;
  categoryId: string;
  createdById: string;
}

export interface EventUpdateData {
  title?: string;
  description?: string;
  date?: Date;
  location?: string;
  totalTickets?: number;
  price?: number;
  imageUrl?: string | null;
  categoryId?: string;
  status?: EventStatus;
}

export interface EventRepository {
  list(filter: EventListFilter): Promise<{
    data: EventResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  getById(id: string, isAdmin?: boolean): Promise<EventResponse | null>;
  findRawById(id: string): Promise<EventRecord | null>;
  create(data: EventCreateData): Promise<EventResponse>;
  update(
    id: string,
    data: EventUpdateData,
    current: { totalTickets: number; availableTickets: number },
  ): Promise<EventResponse>;
  delete(id: string): Promise<void>;
  countBookings(eventId: string): Promise<number>;
}

export class PrismaEventRepository implements EventRepository {
  async list(filter: EventListFilter) {
    const isAdmin = filter.isAdmin === true;

    const where: Prisma.EventWhereInput = {};

    if (!isAdmin) {
      // Public listing: only future published events, always.
      where.status = "PUBLISHED";
    } else if (filter.status) {
      where.status = filter.status;
    }

    if (filter.categoryId) {
      where.categoryId = filter.categoryId;
    }

    if (filter.search) {
      where.OR = [
        { title: { contains: filter.search } },
        { description: { contains: filter.search } },
      ];
    }

    {
      // Public listing stays future-only even when a range is requested
      // (past bounds simply yield an empty slice via the ANDed conditions).
      const dateFilter: Prisma.DateTimeFilter = {};
      if (!isAdmin) dateFilter.gt = new Date();
      if (filter.dateFrom) dateFilter.gte = new Date(filter.dateFrom);
      if (filter.dateTo) dateFilter.lte = new Date(filter.dateTo);
      if (Object.keys(dateFilter).length > 0) where.date = dateFilter;
    }

    const cacheKey = { ...filter, isAdmin } as unknown as Record<string, unknown>;
    const cached = await getCachedEventList<{
      data: ReturnType<typeof serializeEvent>[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(cacheKey);
    if (cached) return cached;

    const skip = (filter.page - 1) * filter.limit;

    const [data, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy: { date: "asc" },
        include: EVENT_INCLUDE,
      }),
      prisma.event.count({ where }),
    ]);

    const result = {
      data: data.map(serializeEvent),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.ceil(total / filter.limit),
      },
    };

    await cacheEventList(cacheKey, result);
    return result;
  }

  async getById(id: string, isAdmin = false) {
    const cached = await getCachedEvent<ReturnType<typeof serializeEvent>>(id);
    if (cached) {
      if (!isAdmin && cached.status !== "PUBLISHED") return null;
      return cached;
    }

    const event = await prisma.event.findUnique({
      where: { id },
      include: EVENT_INCLUDE,
    });

    if (!event) return null;
    if (!isAdmin && event.status !== "PUBLISHED") return null;

    const result = serializeEvent(event);
    await cacheEvent(id, result);
    return result;
  }

  async findRawById(id: string) {
    return prisma.event.findUnique({ where: { id } });
  }

  async create(data: EventCreateData) {
    const event = await prisma.event.create({
      data: {
        title: data.title,
        description: data.description,
        date: data.date,
        location: data.location,
        totalTickets: data.totalTickets,
        availableTickets: data.availableTickets,
        price: data.price,
        imageUrl: data.imageUrl,
        status: data.status,
        categoryId: data.categoryId,
        createdById: data.createdById,
      },
      include: EVENT_INCLUDE,
    });

    return serializeEvent(event);
  }

  async update(
    id: string,
    data: EventUpdateData,
    current: { totalTickets: number; availableTickets: number },
  ) {
    const updateData: Prisma.EventUpdateInput = {};

    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.date !== undefined) updateData.date = data.date;
    if (data.location !== undefined) updateData.location = data.location;
    if (data.totalTickets !== undefined) {
      const diff = data.totalTickets - current.totalTickets;
      updateData.totalTickets = data.totalTickets;
      updateData.availableTickets = current.availableTickets + diff;
    }
    if (data.price !== undefined) updateData.price = data.price;
    if (data.imageUrl !== undefined) updateData.imageUrl = data.imageUrl;

    if (data.categoryId !== undefined) {
      updateData.category = { connect: { id: data.categoryId } };
    }

    if (data.status !== undefined) {
      updateData.status = data.status;
    }

    const event = await prisma.event.update({
      where: { id },
      data: updateData,
      include: EVENT_INCLUDE,
    });

    return serializeEvent(event);
  }

  async delete(id: string): Promise<void> {
    await prisma.event.delete({ where: { id } });
  }

  async countBookings(eventId: string): Promise<number> {
    return prisma.booking.count({ where: { eventId } });
  }
}

function serializeEvent(event: {
  id: string;
  title: string;
  description: string;
  date: Date;
  location: string;
  totalTickets: number;
  availableTickets: number;
  price: number | { toString(): string };
  imageUrl: string | null;
  status: EventStatus;
  category: { id: string; name: string; slug: string };
  createdBy: { id: string; name: string };
  createdAt: Date;
}) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    date: event.date.toISOString(),
    location: event.location,
    totalTickets: event.totalTickets,
    availableTickets: event.availableTickets,
    price: Number(event.price),
    imageUrl: event.imageUrl,
    status: event.status,
    category: {
      id: event.category.id,
      name: event.category.name,
      slug: event.category.slug,
    },
    createdBy: event.createdBy,
    createdAt: event.createdAt.toISOString(),
  };
}
