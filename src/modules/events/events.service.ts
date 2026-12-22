import type { EventsServiceContract, EventRequester } from "../../types/contracts.js";
import type { EventStatus } from "../../types/responses.js";
import type { EventRepository } from "../../repositories/event.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventNotifier } from "../../observers/booking.observer.js";
import { BookingObserver } from "../../observers/booking.observer.js";
import { EventError } from "../../domain/errors.js";

// Allowed lifecycle moves. Same-status writes are no-ops (handled by callers).
// SUSPENDED is moderation-only: admins suspend any non-CANCELLED event and
// restore it explicitly; organizers leave it only via content-edit auto-DRAFT.
const ALLOWED_TRANSITIONS: Readonly<Record<EventStatus, readonly EventStatus[]>> = {
  DRAFT: ["PUBLISHED", "CANCELLED", "SUSPENDED"],
  PUBLISHED: ["CANCELLED", "SUSPENDED"],
  SUSPENDED: ["PUBLISHED", "DRAFT", "CANCELLED"],
  CANCELLED: [],
};

// Content fields whose edit on a SUSPENDED event auto-transitions it to DRAFT
// for organizers (re-moderation). Status itself is never a content field.
const CONTENT_FIELDS = [
  "title",
  "description",
  "date",
  "location",
  "totalTickets",
  "price",
  "imageUrl",
  "categoryId",
] as const;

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
    scope?: "public" | "own";
    isAdmin?: boolean;
    requester?: EventRequester;
  }) {
    const forcePublic = params.scope === "public";
    const isAdmin = !forcePublic && params.isAdmin === true;
    const isOwnerScope =
      !forcePublic && !isAdmin && params.requester?.role === "ORGANIZER";

    let categoryId: string | undefined;
    if (params.category) {
      categoryId = await this.resolveCategoryFilter(params.category, isAdmin);
    }

    return this.events.list({
      ...params,
      categoryId,
      isAdmin,
      ...(isOwnerScope
        ? {
            requesterId: (params.requester as EventRequester).userId,
            requesterRole: (params.requester as EventRequester).role,
          }
        : {}),
    });
  }

  async getById(id: string, isAdmin = false, requesterId?: string) {
    return this.events.getById(id, isAdmin, requesterId);
  }

  async create(
    data: {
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
    },
    auth: EventRequester = { userId: "", role: "ADMIN" },
  ) {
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

    // Organizers own their events (organizerId=self); admin-created events
    // stay platform events (organizerId NULL). Organizers cannot birth an
    // event directly into a moderation/terminal status.
    if (auth.role === "ORGANIZER" && (status === "SUSPENDED" || status === "CANCELLED")) {
      throw new EventError(
        "Недопустима зміна статусу події",
        409,
        "EVENT_STATUS_TRANSITION_INVALID",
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
      organizerId: auth.role === "ORGANIZER" ? data.createdById : null,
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
    auth?: EventRequester,
  ) {
    const existing = await this.events.findRawById(id);
    if (!existing) return null;

    assertOwnership(existing.organizerId, auth);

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
      // Only admins restore a suspended event explicitly. An organizer edit
      // of a suspended event auto-transitions it to DRAFT below instead.
      if (existing.status === "SUSPENDED" && auth?.role === "ORGANIZER") {
        throw new EventError(
          "Недопустима зміна статусу події",
          409,
          "EVENT_STATUS_TRANSITION_INVALID",
        );
      }
      const effectiveDate = data.date !== undefined ? new Date(data.date) : existing.date;
      if (data.status === "PUBLISHED" && effectiveDate.getTime() <= Date.now()) {
        throw new EventError(
          "Неможливо опублікувати подію з датою у минулому",
          409,
          "EVENT_PUBLISH_PAST",
        );
      }
    }

    // Organizer content edits on a SUSPENDED event send it back to DRAFT for
    // re-moderation. Admins keep the SUSPENDED status until they restore it
    // explicitly via a status transition.
    const touchesContent = CONTENT_FIELDS.some((field) => data[field] !== undefined);
    const autoDraft =
      existing.status === "SUSPENDED" &&
      auth?.role === "ORGANIZER" &&
      (data.status === undefined || data.status === existing.status) &&
      touchesContent;
    const nextStatus = autoDraft
      ? ("DRAFT" as const)
      : data.status !== undefined && data.status !== existing.status
        ? data.status
        : undefined;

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
        ...(nextStatus !== undefined ? { status: nextStatus } : {}),
        // Leaving SUSPENDED clears the moderation reason; entering it always
        // sets one (via suspend()).
        ...(nextStatus !== undefined && existing.status === "SUSPENDED"
          ? { suspendReason: null }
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

  // Moderation: admin-only (enforced at the route layer). Any non-CANCELLED
  // event becomes SUSPENDED with a mandatory reason; re-suspending updates
  // the reason.
  async suspend(id: string, reason: string) {
    const existing = await this.events.findRawById(id);
    if (!existing) return null;

    if (existing.status === "CANCELLED") {
      throw new EventError(
        "Недопустима зміна статусу події",
        409,
        "EVENT_STATUS_TRANSITION_INVALID",
      );
    }

    assertTransitionAllowed(existing.status, "SUSPENDED");

    const event = await this.events.update(
      id,
      { status: "SUSPENDED", suspendReason: reason },
      {
        totalTickets: existing.totalTickets,
        availableTickets: existing.availableTickets,
      },
    );

    await this.observer.notify({ type: "event.mutated", eventId: id });
    return event;
  }

  async delete(id: string, auth?: EventRequester) {
    const existing = await this.events.findRawById(id);
    if (!existing) return false;

    assertOwnership(existing.organizerId, auth);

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

// Organizers may touch only their own events (organizerId == self). Admins
// are unrestricted; platform events (organizerId NULL) belong to nobody, so
// organizers can never mutate them. Absent auth (legacy callers) skips the
// check; routes always pass it.
function assertOwnership(
  organizerId: string | null,
  auth: EventRequester | undefined,
): void {
  if (auth?.role !== "ORGANIZER") return;
  if (organizerId === null || organizerId !== auth.userId) {
    throw new EventError(
      "Ви не є власником цієї події",
      403,
      "EVENT_ORGANIZER_FORBIDDEN",
    );
  }
}
