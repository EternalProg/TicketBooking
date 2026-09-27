import { prisma } from "../../lib/prisma.js";
import type { EventsServiceContract } from "../../types/contracts.js";
import type { EventStatus } from "../../types/responses.js";
import {
  cacheEventList,
  getCachedEventList,
  cacheEvent,
  getCachedEvent,
  invalidateEventCache,
} from "../../lib/redis.js";
import type { Prisma } from "../../generated/prisma/client.js";

const EVENT_INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
} as const;

// Allowed lifecycle moves. Same-status writes are no-ops (handled by callers).
const ALLOWED_TRANSITIONS: Readonly<Record<EventStatus, readonly EventStatus[]>> = {
  DRAFT: ["PUBLISHED", "CANCELLED"],
  PUBLISHED: ["CANCELLED"],
  CANCELLED: [],
};

export class EventsService implements EventsServiceContract {
  async list(params: {
    page: number;
    limit: number;
    category?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    status?: EventStatus;
    isAdmin?: boolean;
  }) {
    const isAdmin = params.isAdmin === true;

    const where: Prisma.EventWhereInput = {};

    if (!isAdmin) {
      // Public listing: only future published events, always.
      where.status = "PUBLISHED";
    } else if (params.status) {
      where.status = params.status;
    }

    if (params.category) {
      where.categoryId = await resolveCategoryFilter(params.category, isAdmin);
    }

    if (params.search) {
      where.OR = [
        { title: { contains: params.search } },
        { description: { contains: params.search } },
      ];
    }

    {
      // Public listing stays future-only even when a range is requested
      // (past bounds simply yield an empty slice via the ANDed conditions).
      const dateFilter: Prisma.DateTimeFilter = {};
      if (!isAdmin) dateFilter.gt = new Date();
      if (params.dateFrom) dateFilter.gte = new Date(params.dateFrom);
      if (params.dateTo) dateFilter.lte = new Date(params.dateTo);
      if (Object.keys(dateFilter).length > 0) where.date = dateFilter;
    }

    const cacheKey = { ...params, isAdmin } as unknown as Record<string, unknown>;
    const cached = await getCachedEventList<{
      data: ReturnType<typeof serializeEvent>[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(cacheKey);
    if (cached) return cached;

    const skip = (params.page - 1) * params.limit;

    const [data, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: params.limit,
        orderBy: { date: "asc" },
        include: EVENT_INCLUDE,
      }),
      prisma.event.count({ where }),
    ]);

    const result = {
      data: data.map(serializeEvent),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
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

  async create(data: {
    title: string;
    description: string;
    date: string;
    location: string;
    totalTickets: number;
    price: number;
    imageUrl?: string;
    categoryId: string;
    status?: EventStatus;
    createdById: string;
  }) {
    const category = await prisma.category.findUnique({
      where: { id: data.categoryId },
    });
    if (!category) {
      throw new EventError("Категорію не знайдено", 404, "CATEGORY_INVALID");
    }
    if (!category.isActive) {
      throw new EventError(
        "Категорія неактивна і не може бути використана для нової події",
        400,
        "CATEGORY_INVALID",
      );
    }

    const status = data.status ?? "DRAFT";
    if (status === "PUBLISHED" && new Date(data.date).getTime() <= Date.now()) {
      throw new EventError(
        "Неможливо опублікувати подію з датою у минулому",
        409,
        "EVENT_PUBLISH_PAST",
      );
    }

    const event = await prisma.event.create({
      data: {
        title: data.title,
        description: data.description,
        date: new Date(data.date),
        location: data.location,
        totalTickets: data.totalTickets,
        availableTickets: data.totalTickets,
        price: data.price,
        imageUrl: data.imageUrl ?? null,
        status,
        categoryId: data.categoryId,
        createdById: data.createdById,
      },
      include: EVENT_INCLUDE,
    });

    await invalidateEventCache();
    return serializeEvent(event);
  }

  async update(
    id: string,
    data: {
      title?: string;
      description?: string;
      date?: string;
      location?: string;
      totalTickets?: number;
      price?: number;
      imageUrl?: string | null;
      categoryId?: string;
      status?: EventStatus;
    },
  ) {
    const existing = await prisma.event.findUnique({ where: { id } });
    if (!existing) return null;

    const updateData: Prisma.EventUpdateInput = {};

    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.date !== undefined) updateData.date = new Date(data.date);
    if (data.location !== undefined) updateData.location = data.location;
    if (data.totalTickets !== undefined) {
      const soldTickets = existing.totalTickets - existing.availableTickets;
      if (data.totalTickets < soldTickets) {
        throw new EventError(
          "Нова кількість квитків не може бути меншою за кількість вже проданих квитків",
          409,
          "EVENT_CAPACITY_BELOW_SOLD",
        );
      }
      const diff = data.totalTickets - existing.totalTickets;
      updateData.totalTickets = data.totalTickets;
      updateData.availableTickets = existing.availableTickets + diff;
    }
    if (data.price !== undefined) updateData.price = data.price;
    if (data.imageUrl !== undefined) updateData.imageUrl = data.imageUrl;

    if (data.categoryId !== undefined) {
      const category = await prisma.category.findUnique({
        where: { id: data.categoryId },
      });
      if (!category) {
        throw new EventError("Категорію не знайдено", 404, "CATEGORY_INVALID");
      }
      if (!category.isActive) {
        throw new EventError(
          "Категорія неактивна і не може бути використана для події",
          400,
          "CATEGORY_INVALID",
        );
      }
      updateData.category = { connect: { id: data.categoryId } };
    }

    if (data.status !== undefined && data.status !== existing.status) {
      assertTransitionAllowed(existing.status, data.status);
      const effectiveDate = data.date !== undefined ? new Date(data.date) : existing.date;
      if (data.status === "PUBLISHED" && effectiveDate.getTime() <= Date.now()) {
        throw new EventError(
          "Неможливо опублікувати подію з датою у минулому",
          409,
          "EVENT_PUBLISH_PAST",
        );
      }
      updateData.status = data.status;
    }

    const event = await prisma.event.update({
      where: { id },
      data: updateData,
      include: EVENT_INCLUDE,
    });

    await invalidateEventCache(id);
    return serializeEvent(event);
  }

  async delete(id: string) {
    const existing = await prisma.event.findUnique({ where: { id } });
    if (!existing) return false;

    const bookingCount = await prisma.booking.count({ where: { eventId: id } });
    if (bookingCount > 0) {
      throw new EventError(
        "Неможливо видалити подію, оскільки на неї вже є бронювання",
        409,
        "EVENT_HAS_BOOKINGS",
      );
    }

    try {
      await prisma.event.delete({ where: { id } });
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: string }).code === "P2003"
      ) {
        throw new EventError(
          "Неможливо видалити подію, оскільки на неї вже є бронювання",
          409,
          "EVENT_HAS_BOOKINGS",
        );
      }
      throw err;
    }
    await invalidateEventCache(id);
    return true;
  }
}

export class EventError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string,
  ) {
    super(message);
    this.name = "EventError";
  }
}

function assertTransitionAllowed(from: EventStatus, to: EventStatus): void {
  const allowed = ALLOWED_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new EventError(
      "Недопустима зміна статусу події",
      409,
      "EVENT_STATUS_TRANSITION_INVALID",
    );
  }
}

// Anonymous filter accepts a category slug or ID. Unknown categories always
// fail; inactive ones fail for non-admins (admins may inspect everything).
async function resolveCategoryFilter(raw: string, isAdmin: boolean): Promise<string> {
  const category = await prisma.category.findFirst({
    where: { OR: [{ id: raw }, { slug: raw }] },
    select: { id: true, isActive: true },
  });
  if (!category || (!isAdmin && !category.isActive)) {
    throw new EventError(
      "Категорію не знайдено або вона неактивна",
      400,
      "CATEGORY_INVALID",
    );
  }
  return category.id;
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
