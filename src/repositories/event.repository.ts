import { prisma } from "../lib/prisma.js";
import {
  cacheEventList,
  getCachedEventList,
  cacheEvent,
  getCachedEvent,
} from "../lib/redis.js";
import type { Prisma, Event as EventRecord } from "../generated/prisma/client.js";
import type { EventResponse, EventStatus, Role } from "../types/responses.js";

export type { EventRecord };

const EVENT_INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
} as const;

export type EventAvailabilityFilter = "available" | "sold-out";
export type EventSortField = "date" | "price" | "popularity" | "availability";
export type EventSortOrder = "asc" | "desc";

export interface EventListFilter {
  page: number;
  limit: number;
  categoryId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: EventStatus;
  minPrice?: number;
  maxPrice?: number;
  availability?: EventAvailabilityFilter;
  sort?: EventSortField;
  order?: EventSortOrder;
  isAdmin?: boolean;
  // Owner scope for ORGANIZER listing: organizers see only their own rows
  // (organizerId = requesterId) in every status; ?status= narrows within the
  // owned rows. Guests/USERs leave both fields unset (public predicate).
  requesterId?: string;
  requesterRole?: Role;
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
  organizerId: string | null;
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
  suspendReason?: string | null;
}

export interface EventRepository {
  list(filter: EventListFilter): Promise<{
    data: EventResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  getById(
    id: string,
    isAdmin?: boolean,
    requesterId?: string,
  ): Promise<EventResponse | null>;
  findRawById(id: string): Promise<EventRecord | null>;
  listEligible(now: Date): Promise<EventResponse[]>;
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
    const isOwnerScope =
      !isAdmin &&
      filter.requesterRole === "ORGANIZER" &&
      filter.requesterId !== undefined;

    const where: Prisma.EventWhereInput = {};

    if (isAdmin) {
      if (filter.status) where.status = filter.status;
    } else if (isOwnerScope) {
      // Owner-scoped listing: only own rows, in every status — no forced
      // PUBLISHED and no future-only predicate. ?status= applies within the
      // owned rows.
      where.organizerId = filter.requesterId;
      if (filter.status) where.status = filter.status;
    } else {
      // Public listing: only future published events, always.
      where.status = "PUBLISHED";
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
      // Owner-scoped (organizer) and admin listings have no future-only
      // predicate: organizers see own past/draft rows too.
      const dateFilter: Prisma.DateTimeFilter = {};
      if (!isAdmin && !isOwnerScope) dateFilter.gt = new Date();
      if (filter.dateFrom) dateFilter.gte = new Date(filter.dateFrom);
      if (filter.dateTo) dateFilter.lte = new Date(filter.dateTo);
      if (Object.keys(dateFilter).length > 0) where.date = dateFilter;
    }

    if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
      const priceFilter: Prisma.DecimalFilter = {};
      if (filter.minPrice !== undefined) priceFilter.gte = filter.minPrice;
      if (filter.maxPrice !== undefined) priceFilter.lte = filter.maxPrice;
      where.price = priceFilter;
    }

    if (filter.availability === "available") {
      where.availableTickets = { gt: 0 };
    } else if (filter.availability === "sold-out") {
      where.availableTickets = { equals: 0 };
    }

    // The cache key is the full filter, which includes requesterId for
    // owner-scoped listings — organizer A never reads organizer B's cached
    // page (no cross-organizer cache poisoning).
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
        orderBy: buildEventOrderBy(filter.sort, filter.order),
        include: EVENT_INCLUDE,
      }),
      prisma.event.count({ where }),
    ]);

    // One groupBy per page (not per row) for confirmed sold-ticket counts.
    const soldByEventId = await fetchConfirmedSoldTickets(data.map((event) => event.id));

    const result = {
      data: data.map((event) => serializeEvent(event, soldByEventId.get(event.id) ?? 0)),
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

  async getById(id: string, isAdmin = false, requesterId?: string) {
    const cached = await getCachedEvent<ReturnType<typeof serializeEvent>>(id);
    if (cached) {
      if (!isAdmin && cached.status !== "PUBLISHED" && !isOwner(cached, requesterId)) {
        return null;
      }
      return cached;
    }

    const event = await prisma.event.findUnique({
      where: { id },
      include: EVENT_INCLUDE,
    });

    if (!event) return null;
    // Public detail mirrors the list predicate (PUBLISHED only). Admins see
    // everything; organizers additionally see their own non-published events
    // (DRAFT/SUSPENDED/CANCELLED owned rows), everyone else gets a 404.
    if (!isAdmin && event.status !== "PUBLISHED" && !isOwner(event, requesterId)) {
      return null;
    }

    const soldByEventId = await fetchConfirmedSoldTickets([event.id]);
    const result = serializeEvent(event, soldByEventId.get(event.id) ?? 0);
    await cacheEvent(id, result);
    return result;
  }

  async findRawById(id: string) {
    return prisma.event.findUnique({ where: { id } });
  }

  // Eligibility for recommendations: future, published, tickets available.
  // Draft/cancelled/past/sold-out events never reach the ranking step.
  async listEligible(now: Date) {
    const events = await prisma.event.findMany({
      where: {
        status: "PUBLISHED",
        date: { gt: now },
        availableTickets: { gt: 0 },
      },
      orderBy: { date: "asc" },
      include: EVENT_INCLUDE,
    });
    const soldByEventId = await fetchConfirmedSoldTickets(
      events.map((event) => event.id),
    );
    return events.map((event) => serializeEvent(event, soldByEventId.get(event.id) ?? 0));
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
        organizerId: data.organizerId,
      },
      include: EVENT_INCLUDE,
    });

    // A freshly created event cannot have bookings yet.
    return serializeEvent(event, 0);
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

    if (data.suspendReason !== undefined) {
      updateData.suspendReason = data.suspendReason;
    }

    // Cancelling an event closes its confirmed bookings in the same transaction,
    // so a cancelled event never keeps confirmed bookings (or revenue in reports).
    const event =
      data.status === "CANCELLED"
        ? await prisma.$transaction(async (tx) => {
            await tx.booking.updateMany({
              where: { eventId: id, status: "CONFIRMED" },
              data: { status: "CANCELLED" },
            });
            return tx.event.update({
              where: { id },
              data: {
                ...updateData,
                availableTickets: data.totalTickets ?? current.totalTickets,
              },
              include: EVENT_INCLUDE,
            });
          })
        : await prisma.event.update({
            where: { id },
            data: updateData,
            include: EVENT_INCLUDE,
          });

    const soldByEventId = await fetchConfirmedSoldTickets([event.id]);
    return serializeEvent(event, soldByEventId.get(event.id) ?? 0);
  }

  async delete(id: string): Promise<void> {
    await prisma.event.delete({ where: { id } });
  }

  async countBookings(eventId: string): Promise<number> {
    return prisma.booking.count({ where: { eventId } });
  }
}

function serializeEvent(
  event: {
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
    suspendReason: string | null;
    organizerId: string | null;
    category: { id: string; name: string; slug: string };
    createdBy: { id: string; name: string };
    createdAt: Date;
  },
  soldTickets = 0,
) {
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
    suspendReason: event.suspendReason,
    organizerId: event.organizerId,
    category: {
      id: event.category.id,
      name: event.category.name,
      slug: event.category.slug,
    },
    createdBy: event.createdBy,
    createdAt: event.createdAt.toISOString(),
    soldTickets,
    occupancy: event.totalTickets > 0 ? soldTickets / event.totalTickets : 0,
  };
}

// Ownership for detail visibility: an organizer sees their own non-published
// events; platform (organizerId NULL) events belong to nobody.
function isOwner(
  event: { organizerId: string | null },
  requesterId: string | undefined,
): boolean {
  return (
    requesterId !== undefined &&
    event.organizerId !== null &&
    event.organizerId === requesterId
  );
}

// Popularity is approximated by booking interest: relation-count ordering
// over all bookings (confirmed and cancelled alike). Callers that need
// exact confirmed counts use fetchConfirmedSoldTickets.
function buildEventOrderBy(
  sort: EventSortField | undefined,
  order: EventSortOrder | undefined,
): Prisma.EventOrderByWithRelationInput {
  const direction = order === "desc" ? "desc" : "asc";
  switch (sort) {
    case "price":
      return { price: direction };
    case "popularity":
      return { bookings: { _count: direction } };
    case "availability":
      return { availableTickets: direction };
    case "date":
    default:
      return { date: direction };
  }
}

async function fetchConfirmedSoldTickets(
  eventIds: string[],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await prisma.booking.groupBy({
    by: ["eventId"],
    where: { eventId: { in: eventIds }, status: "CONFIRMED" },
    _sum: { quantity: true },
  });
  return new Map(rows.map((row) => [row.eventId, row._sum.quantity ?? 0]));
}
