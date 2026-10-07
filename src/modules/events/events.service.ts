import type { EventsServiceContract } from "../../types/contracts.js";
import type { EventStatus } from "../../types/responses.js";
import type { EventRepository } from "../../repositories/event.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventNotifier } from "../../observers/booking.observer.js";
import { BookingObserver } from "../../observers/booking.observer.js";
import { EventError } from "../../domain/errors.js";

// Allowed lifecycle moves. Same-status writes are no-ops (handled by callers).
const ALLOWED_TRANSITIONS: Readonly<Record<EventStatus, readonly EventStatus[]>> = {
  DRAFT: ["PUBLISHED", "CANCELLED"],
  PUBLISHED: ["CANCELLED"],
  CANCELLED: [],
};

export class EventsService implements EventsServiceContract {
  constructor(
    private events: EventRepository,
    private categories: CategoryRepository,
    private observer: EventNotifier = new BookingObserver(),
  ) {}

  async list(params: {
    page: number;
    limit: number;
    category?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    status?: EventStatus;
    minPrice?: number;
    maxPrice?: number;
    availability?: "available" | "sold-out";
    sort?: "date" | "price" | "popularity" | "availability";
    order?: "asc" | "desc";
    isAdmin?: boolean;
  }) {
    const isAdmin = params.isAdmin === true;

    let categoryId: string | undefined;
    if (params.category) {
      categoryId = await this.resolveCategoryFilter(params.category, isAdmin);
    }

    return this.events.list({ ...params, categoryId, isAdmin });
  }

  async getById(id: string, isAdmin = false) {
    return this.events.getById(id, isAdmin);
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
    const category = await this.categories.findById(data.categoryId);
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

    const event = await this.events.create({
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
    });

    await this.observer.notify({ type: "event.mutated" });
    return event;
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
    const existing = await this.events.findRawById(id);
    if (!existing) return null;

    if (data.totalTickets !== undefined) {
      const soldTickets = existing.totalTickets - existing.availableTickets;
      if (data.totalTickets < soldTickets) {
        throw new EventError(
          "Нова кількість квитків не може бути меншою за кількість вже проданих квитків",
          409,
          "EVENT_CAPACITY_BELOW_SOLD",
        );
      }
    }

    if (data.categoryId !== undefined) {
      const category = await this.categories.findById(data.categoryId);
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
    }

    const event = await this.events.update(
      id,
      {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.date !== undefined ? { date: new Date(data.date) } : {}),
        ...(data.location !== undefined ? { location: data.location } : {}),
        ...(data.totalTickets !== undefined ? { totalTickets: data.totalTickets } : {}),
        ...(data.price !== undefined ? { price: data.price } : {}),
        ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
        ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
        ...(data.status !== undefined && data.status !== existing.status
          ? { status: data.status }
          : {}),
      },
      {
        totalTickets: existing.totalTickets,
        availableTickets: existing.availableTickets,
      },
    );

    await this.observer.notify({ type: "event.mutated", eventId: id });
    return event;
  }

  async delete(id: string) {
    const existing = await this.events.findRawById(id);
    if (!existing) return false;

    const bookingCount = await this.events.countBookings(id);
    if (bookingCount > 0) {
      throw new EventError(
        "Неможливо видалити подію, оскільки на неї вже є бронювання",
        409,
        "EVENT_HAS_BOOKINGS",
      );
    }

    await this.events.delete(id).catch((err) => {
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
    });
    await this.observer.notify({ type: "event.mutated", eventId: id });
    return true;
  }

  // Anonymous filter accepts a category slug or ID. Unknown categories always
  // fail; inactive ones fail for non-admins (admins may inspect everything).
  private async resolveCategoryFilter(raw: string, isAdmin: boolean): Promise<string> {
    const category = await this.categories.findByIdOrSlug(raw);
    if (!category || (!isAdmin && !category.isActive)) {
      throw new EventError(
        "Категорію не знайдено або вона неактивна",
        400,
        "CATEGORY_INVALID",
      );
    }
    return category.id;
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
