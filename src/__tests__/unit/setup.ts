import { beforeAll, beforeEach, afterAll } from "vitest";
import { buildApp } from "../../app.js";
import type {
  AdminServiceContract,
  AppDependencies,
  AuthServiceContract,
  BookingsServiceContract,
  CategoriesServiceContract,
  EventsServiceContract,
  EventRequester,
  HealthServiceContract,
  OrganizerServiceContract,
  RecommendationServiceContract,
  TokenBlacklist,
} from "../../types/contracts.js";
import type {
  AdminBookingResponse,
  BookingResponse,
  CategoryResponse,
  EventResponse,
  EventStatus,
  OrganizerRequestDetailResponse,
  OrganizerRequestResponse,
  OrganizerRequestStatus,
  Role,
} from "../../types/responses.js";
import type { FastifyInstance } from "fastify";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../../lib/jwt.js";
import { BookingError } from "../../domain/errors.js";
import { EventError } from "../../domain/errors.js";
import { CategoryError } from "../../domain/errors.js";
import { AppError } from "../../domain/errors.js";
import {
  RECOMMENDATIONS_MAX_LIMIT,
  PREFERENCE_KEYWORDS_MAX_LENGTH,
} from "../../modules/recommendations/recommendation.service.js";
import { buildRankContext } from "../../modules/recommendations/strategies.js";
import { selectStrategy } from "../../modules/recommendations/strategy.factory.js";
import { eventTokens } from "../../domain/recommendation.js";
import { tokenize } from "../../domain/tokenize.js";
import {
  HIGH_OCCUPANCY_THRESHOLD,
  LOW_OCCUPANCY_THRESHOLD,
  bucketByMonth,
  demandBand,
  occupancy,
} from "../../domain/reporting.js";
import { ConflictError, UnauthorizedError } from "../../domain/errors.js";
import { CATEGORY_SEED_DATA } from "../../modules/categories/category-data.js";
import crypto from "node:crypto";

type TestUser = {
  id: string;
  email: string;
  password: string;
  name: string;
  role: Role;
  createdAt: Date;
};

type TestCategory = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type TestEvent = {
  id: string;
  title: string;
  description: string;
  date: Date;
  location: string;
  totalTickets: number;
  availableTickets: number;
  price: number;
  imageUrl: string | null;
  status: EventStatus;
  suspendReason: string | null;
  organizerId: string | null;
  categoryId: string;
  category: { id: string; name: string; slug: string };
  createdBy: { id: string; name: string };
  createdAt: Date;
};

type TestOrganizerRequest = {
  id: string;
  userId: string;
  status: OrganizerRequestStatus;
  message: string | null;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  decidedAt: Date | null;
};

type TestBooking = {
  id: string;
  eventId: string;
  userId: string;
  quantity: number;
  totalPrice: number;
  status: "CONFIRMED" | "CANCELLED";
  createdAt: Date;
  updatedAt: Date;
};

const ALLOWED_TRANSITIONS: Record<EventStatus, readonly EventStatus[]> = {
  DRAFT: ["PUBLISHED", "CANCELLED", "SUSPENDED"],
  PUBLISHED: ["CANCELLED", "SUSPENDED"],
  SUSPENDED: ["PUBLISHED", "DRAFT", "CANCELLED"],
  CANCELLED: [],
};

const DEMOTE_SUSPEND_REASON = "Роль організатора відкликано";

function categoryRef(slug: string): { id: string; name: string; slug: string } {
  const entry = CATEGORY_SEED_DATA.find((candidate) => candidate.slug === slug);
  if (!entry) throw new Error(`Unknown category slug in test setup: ${slug}`);
  return { id: `test-cat-${slug}`, name: entry.name, slug: entry.slug };
}

class InMemoryTokenBlacklist implements TokenBlacklist {
  private blacklisted = new Set<string>();

  reset(): void {
    this.blacklisted.clear();
  }

  async blacklist(jti: string): Promise<void> {
    this.blacklisted.add(jti);
  }

  async isBlacklisted(jti: string): Promise<boolean> {
    return this.blacklisted.has(jti);
  }
}

class TestStore {
  users = new Map<string, TestUser>();
  categories = new Map<string, TestCategory>();
  events = new Map<string, TestEvent>();
  bookings = new Map<string, TestBooking>();
  organizerRequests = new Map<string, TestOrganizerRequest>();
  interests: Array<{ userId: string; categoryId: string }> = [];
  keywords = new Map<string, string>();

  reset(): void {
    this.users.clear();
    this.categories.clear();
    this.events.clear();
    this.bookings.clear();
    this.organizerRequests.clear();
    this.interests = [];
    this.keywords.clear();

    this.users.set("test-admin-id", {
      id: "test-admin-id",
      email: "admin@test.com",
      password: "admin123",
      name: "Admin",
      role: "ADMIN",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    this.users.set("test-user-id", {
      id: "test-user-id",
      email: "user@test.com",
      password: "user123",
      name: "User",
      role: "USER",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });

    for (const entry of CATEGORY_SEED_DATA) {
      const id = `test-cat-${entry.slug}`;
      const at = new Date("2026-01-01T00:00:00Z");
      this.categories.set(id, {
        id,
        name: entry.name,
        slug: entry.slug,
        isActive: true,
        createdAt: at,
        updatedAt: at,
      });
    }

    this.events.set("test-event-1", {
      id: "test-event-1",
      title: "Test Event 1",
      description: "Description 1",
      date: new Date("2028-06-01T18:00:00Z"),
      location: "Location 1",
      totalTickets: 100,
      availableTickets: 100,
      price: 50,
      imageUrl: null,
      status: "PUBLISHED",
      suspendReason: null,
      organizerId: null,
      categoryId: "test-cat-music",
      category: categoryRef("music"),
      createdBy: { id: "test-admin-id", name: "Admin" },
      createdAt: new Date("2026-01-03T00:00:00Z"),
    });
    this.events.set("test-event-2", {
      id: "test-event-2",
      title: "Test Event 2",
      description: "Description 2",
      date: new Date("2028-07-01T18:00:00Z"),
      location: "Location 2",
      totalTickets: 1,
      availableTickets: 1,
      price: 100,
      imageUrl: null,
      status: "PUBLISHED",
      suspendReason: null,
      organizerId: null,
      categoryId: "test-cat-theatre",
      category: categoryRef("theatre"),
      createdBy: { id: "test-admin-id", name: "Admin" },
      createdAt: new Date("2026-01-04T00:00:00Z"),
    });
  }
}

class FakeHealthService implements HealthServiceContract {
  async getStatus() {
    return {
      status: "ok" as const,
      checks: {
        server: "ok",
        database: "ok",
        redis: "ok",
      },
      timestamp: new Date().toISOString(),
    };
  }
}

class FakeAuthService implements AuthServiceContract {
  constructor(
    private store: TestStore,
    private tokenBlacklist: TokenBlacklist,
  ) {}

  async register(data: { email: string; password: string; name: string }) {
    const existing = [...this.store.users.values()].find(
      (user) => user.email === data.email,
    );
    if (existing) {
      throw new ConflictError("Email already in use");
    }

    const id = crypto.randomUUID();
    const user: TestUser = {
      id,
      email: data.email,
      password: data.password,
      name: data.name,
      role: "USER",
      createdAt: new Date(),
    };
    this.store.users.set(id, user);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
  }

  async login(data: { email: string; password: string }) {
    const user = [...this.store.users.values()].find(
      (candidate) => candidate.email === data.email,
    );
    if (!user || user.password !== data.password) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const jti = crypto.randomUUID();
    return {
      accessToken: generateAccessToken({ id: user.id, role: user.role, jti }),
      refreshToken: generateRefreshToken({ id: user.id, jti }),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async refreshToken(refreshToken: string) {
    try {
      const decoded = verifyRefreshToken(refreshToken);
      if (await this.tokenBlacklist.isBlacklisted(decoded.jti)) {
        throw new UnauthorizedError("Invalid or expired refresh token");
      }
      const user = this.store.users.get(decoded.id);
      if (!user) {
        throw new UnauthorizedError("User not found");
      }

      return {
        accessToken: generateAccessToken({
          id: user.id,
          role: user.role,
          jti: crypto.randomUUID(),
        }),
      };
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw error;
      }

      throw new UnauthorizedError("Invalid or expired refresh token");
    }
  }

  async logout(jti: string, ttlSeconds: number): Promise<void> {
    await this.tokenBlacklist.blacklist(jti, ttlSeconds);
  }

  async getMe(userId: string) {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new UnauthorizedError("User not found");
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }
}

class FakeEventsService implements EventsServiceContract {
  constructor(private store: TestStore) {}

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
    let events = [...this.store.events.values()];

    if (isAdmin) {
      if (params.status) {
        events = events.filter((event) => event.status === params.status);
      }
    } else if (isOwnerScope) {
      // Owner-scoped listing mirrors production: only own rows in every
      // status (no forced PUBLISHED, no future-only); ?status= narrows
      // within the owned rows.
      const ownerId = (params.requester as EventRequester).userId;
      events = events.filter((event) => event.organizerId === ownerId);
      if (params.status) {
        events = events.filter((event) => event.status === params.status);
      }
    } else {
      const now = Date.now();
      events = events.filter(
        (event) => event.status === "PUBLISHED" && event.date.getTime() > now,
      );
    }

    if (params.category) {
      const category = [...this.store.categories.values()].find(
        (candidate) =>
          candidate.id === params.category || candidate.slug === params.category,
      );
      if (!category || (!isAdmin && !category.isActive)) {
        throw new EventError(
          "Категорію не знайдено або вона неактивна",
          400,
          "CATEGORY_INVALID",
        );
      }
      events = events.filter((event) => event.categoryId === category.id);
    }

    if (params.search) {
      const search = params.search.toLowerCase();
      events = events.filter(
        (event) =>
          event.title.toLowerCase().includes(search) ||
          event.description.toLowerCase().includes(search),
      );
    }

    if (params.dateFrom) {
      const from = new Date(params.dateFrom);
      events = events.filter((event) => event.date >= from);
    }

    if (params.dateTo) {
      const to = new Date(params.dateTo);
      events = events.filter((event) => event.date <= to);
    }

    if (params.minPrice !== undefined) {
      events = events.filter((event) => event.price >= (params.minPrice as number));
    }

    if (params.maxPrice !== undefined) {
      events = events.filter((event) => event.price <= (params.maxPrice as number));
    }

    if (params.availability === "available") {
      events = events.filter((event) => event.availableTickets > 0);
    } else if (params.availability === "sold-out") {
      events = events.filter((event) => event.availableTickets === 0);
    }

    const direction = params.order === "desc" ? -1 : 1;
    const soldCount = (eventId: string) => soldTicketsFor(this.store, eventId);
    switch (params.sort) {
      case "price":
        events.sort((left, right) => (left.price - right.price) * direction);
        break;
      case "popularity":
        events.sort(
          (left, right) => (soldCount(left.id) - soldCount(right.id)) * direction,
        );
        break;
      case "availability":
        events.sort(
          (left, right) => (left.availableTickets - right.availableTickets) * direction,
        );
        break;
      case "date":
      default:
        events.sort(
          (left, right) => (left.date.getTime() - right.date.getTime()) * direction,
        );
        break;
    }

    const total = events.length;
    const skip = (params.page - 1) * params.limit;
    const data = events
      .slice(skip, skip + params.limit)
      .map((event) => serializeEvent(event, soldCount(event.id)));

    return {
      data,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async getById(id: string, isAdmin = false, requesterId?: string) {
    const event = this.store.events.get(id);
    if (!event) return null;
    if (!isAdmin && event.status !== "PUBLISHED") {
      if (
        requesterId === undefined ||
        event.organizerId === null ||
        event.organizerId !== requesterId
      ) {
        return null;
      }
    }
    return serializeEvent(event, soldTicketsFor(this.store, id));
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
    auth?: EventRequester,
  ) {
    const createdBy = this.store.users.get(data.createdById);
    if (!createdBy) {
      throw new Error("Creator not found");
    }

    const category = this.store.categories.get(data.categoryId);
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

    if (
      auth?.role === "ORGANIZER" &&
      (status === "SUSPENDED" || status === "CANCELLED")
    ) {
      throw new EventError(
        "Недопустима зміна статусу події",
        409,
        "EVENT_STATUS_TRANSITION_INVALID",
      );
    }

    const event: TestEvent = {
      id: crypto.randomUUID(),
      title: data.title,
      description: data.description,
      date: new Date(data.date),
      location: data.location,
      totalTickets: data.totalTickets,
      availableTickets: data.totalTickets,
      price: data.price,
      imageUrl: data.imageUrl ?? null,
      status,
      suspendReason: null,
      organizerId: auth?.role === "ORGANIZER" ? data.createdById : null,
      categoryId: category.id,
      category: { id: category.id, name: category.name, slug: category.slug },
      createdBy: { id: createdBy.id, name: createdBy.name },
      createdAt: new Date(),
    };
    this.store.events.set(event.id, event);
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
    auth?: EventRequester,
  ) {
    const event = this.store.events.get(id);
    if (!event) {
      return null;
    }

    if (auth?.role === "ORGANIZER") {
      if (event.organizerId === null || event.organizerId !== auth.userId) {
        throw new EventError(
          "Ви не є власником цієї події",
          403,
          "EVENT_ORGANIZER_FORBIDDEN",
        );
      }
    }

    if (data.totalTickets !== undefined) {
      const soldTickets = event.totalTickets - event.availableTickets;
      if (data.totalTickets < soldTickets) {
        throw new EventError(
          "Нова кількість квитків не може бути меншою за кількість вже проданих квитків",
          409,
          "EVENT_CAPACITY_BELOW_SOLD",
        );
      }
      const diff = data.totalTickets - event.totalTickets;
      event.totalTickets = data.totalTickets;
      event.availableTickets += diff;
    }

    if (data.title !== undefined) event.title = data.title;
    if (data.description !== undefined) event.description = data.description;
    if (data.date !== undefined) event.date = new Date(data.date);
    if (data.location !== undefined) event.location = data.location;
    if (data.price !== undefined) event.price = data.price;
    if (data.imageUrl !== undefined) event.imageUrl = data.imageUrl;

    if (data.categoryId !== undefined) {
      const category = this.store.categories.get(data.categoryId);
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
      event.categoryId = category.id;
      event.category = { id: category.id, name: category.name, slug: category.slug };
    }

    if (data.status !== undefined && data.status !== event.status) {
      if (!ALLOWED_TRANSITIONS[event.status].includes(data.status)) {
        throw new EventError(
          "Недопустима зміна статусу події",
          409,
          "EVENT_STATUS_TRANSITION_INVALID",
        );
      }
      if (event.status === "SUSPENDED" && auth?.role === "ORGANIZER") {
        throw new EventError(
          "Недопустима зміна статусу події",
          409,
          "EVENT_STATUS_TRANSITION_INVALID",
        );
      }
      if (data.status === "PUBLISHED" && event.date.getTime() <= Date.now()) {
        throw new EventError(
          "Неможливо опублікувати подію з датою у минулому",
          409,
          "EVENT_PUBLISH_PAST",
        );
      }
      event.status = data.status;
      if (event.status !== "SUSPENDED") {
        event.suspendReason = null;
      }
    } else if (
      event.status === "SUSPENDED" &&
      auth?.role === "ORGANIZER" &&
      (data.title !== undefined ||
        data.description !== undefined ||
        data.date !== undefined ||
        data.location !== undefined ||
        data.totalTickets !== undefined ||
        data.price !== undefined ||
        data.imageUrl !== undefined ||
        data.categoryId !== undefined)
    ) {
      // Organizer content edits on a suspended event return it to DRAFT.
      event.status = "DRAFT";
      event.suspendReason = null;
    }

    return serializeEvent(event);
  }

  async suspend(id: string, reason: string) {
    const event = this.store.events.get(id);
    if (!event) {
      return null;
    }
    if (event.status === "CANCELLED") {
      throw new EventError(
        "Недопустима зміна статусу події",
        409,
        "EVENT_STATUS_TRANSITION_INVALID",
      );
    }
    if (!ALLOWED_TRANSITIONS[event.status].includes("SUSPENDED")) {
      throw new EventError(
        "Недопустима зміна статусу події",
        409,
        "EVENT_STATUS_TRANSITION_INVALID",
      );
    }
    event.status = "SUSPENDED";
    event.suspendReason = reason;
    return serializeEvent(event);
  }

  async delete(id: string, auth?: EventRequester) {
    const event = this.store.events.get(id);
    if (!event) {
      return false;
    }

    if (auth?.role === "ORGANIZER") {
      if (event.organizerId === null || event.organizerId !== auth.userId) {
        throw new EventError(
          "Ви не є власником цієї події",
          403,
          "EVENT_ORGANIZER_FORBIDDEN",
        );
      }
    }

    const hasBookings = [...this.store.bookings.values()].some(
      (booking) => booking.eventId === id,
    );
    if (hasBookings) {
      throw new EventError(
        "Неможливо видалити подію, оскільки на неї вже є бронювання",
        409,
        "EVENT_HAS_BOOKINGS",
      );
    }

    return this.store.events.delete(id);
  }
}

class FakeCategoriesService implements CategoriesServiceContract {
  constructor(private store: TestStore) {}

  async list(isAdmin = false): Promise<CategoryResponse[]> {
    return [...this.store.categories.values()]
      .filter((category) => isAdmin || category.isActive)
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(serializeCategory);
  }

  async create(data: { name: string; slug: string }): Promise<CategoryResponse> {
    const duplicate = [...this.store.categories.values()].some(
      (category) => category.name === data.name || category.slug === data.slug,
    );
    if (duplicate) {
      throw new CategoryError(
        "Категорія з такою назвою або slug вже існує",
        409,
        "CATEGORY_DUPLICATE",
      );
    }

    const now = new Date();
    const category: TestCategory = {
      id: crypto.randomUUID(),
      name: data.name,
      slug: data.slug,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.store.categories.set(category.id, category);
    return serializeCategory(category);
  }

  async update(
    id: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<CategoryResponse | null> {
    const category = this.store.categories.get(id);
    if (!category) return null;

    if (data.name !== undefined) {
      const duplicate = [...this.store.categories.values()].some(
        (candidate) => candidate.id !== id && candidate.name === data.name,
      );
      if (duplicate) {
        throw new CategoryError(
          "Категорія з такою назвою вже існує",
          409,
          "CATEGORY_DUPLICATE",
        );
      }
      category.name = data.name;
    }
    if (data.isActive !== undefined) category.isActive = data.isActive;
    category.updatedAt = new Date();
    return serializeCategory(category);
  }

  async delete(id: string): Promise<boolean> {
    const category = this.store.categories.get(id);
    if (!category) return false;

    const referenced = [...this.store.events.values()].some(
      (event) => event.categoryId === id,
    );
    const hasInterests = this.store.interests.some(
      (interest) => interest.categoryId === id,
    );
    if (referenced || hasInterests) {
      throw new CategoryError(
        "Неможливо видалити категорію, оскільки вона використовується подіями або вподобаннями користувачів. Деактивуйте її замість видалення",
        409,
        "CATEGORY_IN_USE",
      );
    }

    return this.store.categories.delete(id);
  }
}

class FakeBookingsService implements BookingsServiceContract {
  constructor(private store: TestStore) {}

  async create(
    userId: string,
    eventId: string,
    quantity: number,
  ): Promise<BookingResponse> {
    const event = this.store.events.get(eventId);
    if (!event) {
      throw new BookingError("Event not found", 404);
    }

    if (event.status === "CANCELLED") {
      throw new BookingError(
        "Неможливо забронювати квитки: подію скасовано",
        409,
        "EVENT_CANCELLED",
      );
    }
    if (event.status === "SUSPENDED") {
      throw new BookingError(
        "Неможливо забронювати квитки: подію призупинено",
        409,
        "EVENT_SUSPENDED",
      );
    }
    if (event.status !== "PUBLISHED") {
      throw new BookingError(
        "Неможливо забронювати квитки: подію ще не опубліковано",
        409,
        "EVENT_NOT_PUBLISHED",
      );
    }

    if (event.date.getTime() <= Date.now()) {
      throw new BookingError(
        "Неможливо забронювати квитки на подію, що вже розпочалася або відбулася",
        409,
        "BOOKING_EVENT_PAST",
      );
    }

    if (event.availableTickets < quantity) {
      throw new BookingError(`Only ${event.availableTickets} tickets available`, 409);
    }

    const existing = [...this.store.bookings.values()].find(
      (booking) => booking.userId === userId && booking.eventId === eventId,
    );

    if (existing?.status === "CONFIRMED") {
      throw new BookingError("You already have a booking for this event", 409);
    }

    if (existing?.status === "CANCELLED") {
      existing.status = "CONFIRMED";
      existing.quantity = quantity;
      existing.totalPrice = event.price * quantity;
      existing.updatedAt = new Date();
      event.availableTickets -= quantity;
      return serializeBooking(existing, event);
    }

    const booking: TestBooking = {
      id: crypto.randomUUID(),
      eventId,
      userId,
      quantity,
      totalPrice: event.price * quantity,
      status: "CONFIRMED",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    event.availableTickets -= quantity;
    this.store.bookings.set(booking.id, booking);
    return serializeBooking(booking, event);
  }

  async findByUser(userId: string, page: number, limit: number) {
    const bookings = [...this.store.bookings.values()]
      .filter((booking) => booking.userId === userId)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

    const total = bookings.length;
    const skip = (page - 1) * limit;

    return {
      data: bookings.slice(skip, skip + limit).map((booking) => {
        const event = this.store.events.get(booking.eventId)!;
        return serializeBooking(booking, event);
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string, userId: string) {
    const booking = this.store.bookings.get(id);
    if (!booking || booking.userId !== userId) {
      return null;
    }

    return serializeBooking(booking, this.store.events.get(booking.eventId)!);
  }

  async cancel(id: string, userId: string) {
    const booking = this.store.bookings.get(id);
    if (!booking) {
      throw new BookingError("Booking not found", 404);
    }

    if (booking.userId !== userId) {
      throw new BookingError("Not authorized to cancel this booking", 403);
    }

    if (booking.status !== "CONFIRMED") {
      throw new BookingError("Booking is already cancelled", 400);
    }

    const event = this.store.events.get(booking.eventId)!;
    if (event.date.getTime() - Date.now() < 24 * 60 * 60 * 1000) {
      throw new BookingError(
        "Скасування бронювання можливе не пізніше ніж за 24 години до початку події",
        409,
        "BOOKING_CANCEL_WINDOW_CLOSED",
      );
    }

    booking.status = "CANCELLED";
    booking.updatedAt = new Date();
    event.availableTickets += booking.quantity;

    return { id, status: "CANCELLED" as const };
  }

  async findAllAdmin(params: {
    page: number;
    limit: number;
    eventId?: string;
    status?: string;
  }) {
    let bookings = [...this.store.bookings.values()].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    );

    if (params.eventId) {
      bookings = bookings.filter((booking) => booking.eventId === params.eventId);
    }

    if (params.status === "CONFIRMED" || params.status === "CANCELLED") {
      bookings = bookings.filter((booking) => booking.status === params.status);
    }

    const total = bookings.length;
    const skip = (params.page - 1) * params.limit;

    return {
      data: bookings.slice(skip, skip + params.limit).map((booking) => {
        const user = this.store.users.get(booking.userId)!;
        const event = this.store.events.get(booking.eventId)!;
        return serializeAdminBooking(booking, user, event);
      }),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }
}

class FakeAdminService implements AdminServiceContract {
  constructor(private store: TestStore) {}

  async getStats() {
    const bookings = [...this.store.bookings.values()];
    const confirmed = bookings.filter((booking) => booking.status === "CONFIRMED");
    const cancelled = bookings.filter((booking) => booking.status === "CANCELLED");

    return {
      totalUsers: this.store.users.size,
      totalEvents: this.store.events.size,
      totalBookings: bookings.length,
      confirmedBookings: confirmed.length,
      cancelledBookings: cancelled.length,
      totalRevenue: confirmed.reduce((sum, booking) => sum + booking.totalPrice, 0),
    };
  }

  async getSummary(params: { dateFrom?: string; dateTo?: string }) {
    const stats = await this.getStats();
    const from = params.dateFrom ? new Date(params.dateFrom).getTime() : undefined;
    const to = params.dateTo ? new Date(params.dateTo).getTime() : undefined;
    const rows = [...this.store.bookings.values()].filter(
      (booking) =>
        booking.status === "CONFIRMED" &&
        (from === undefined || booking.createdAt.getTime() >= from) &&
        (to === undefined || booking.createdAt.getTime() <= to),
    );

    return {
      totalUsers: stats.totalUsers,
      totalEvents: stats.totalEvents,
      totalBookings: stats.totalBookings,
      confirmedBookings: stats.confirmedBookings,
      cancelledBookings: stats.cancelledBookings,
      ticketsSold: rows.reduce((sum, booking) => sum + booking.quantity, 0),
      totalRevenue: rows.reduce((sum, booking) => sum + booking.totalPrice, 0),
    };
  }

  async getEventReport(params: { page: number; limit: number; sort: string }) {
    const rows = [...this.store.events.values()].map((event) =>
      fakeEventReportRow(this.store, event),
    );
    const pick = (row: (typeof rows)[number]): number =>
      params.sort === "revenue"
        ? row.revenue
        : params.sort === "bookings"
          ? row.bookings
          : row.occupancy;
    rows.sort((left, right) => {
      if (pick(right) !== pick(left)) return pick(right) - pick(left);
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      return left.eventId.localeCompare(right.eventId);
    });

    const total = rows.length;
    const skip = (params.page - 1) * params.limit;
    return {
      data: rows.slice(skip, skip + params.limit),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async getCategoryReport() {
    const rollup = new Map<
      string,
      {
        categoryId: string;
        name: string;
        slug: string;
        events: number;
        bookings: number;
        tickets: number;
        revenue: number;
      }
    >();
    for (const category of this.store.categories.values()) {
      rollup.set(category.id, {
        categoryId: category.id,
        name: category.name,
        slug: category.slug,
        events: 0,
        bookings: 0,
        tickets: 0,
        revenue: 0,
      });
    }
    for (const event of this.store.events.values()) {
      const sold = soldTicketsFor(this.store, event.id);
      const revenue = [...this.store.bookings.values()]
        .filter(
          (booking) => booking.eventId === event.id && booking.status === "CONFIRMED",
        )
        .reduce((sum, booking) => sum + booking.totalPrice, 0);
      const bookings = [...this.store.bookings.values()].filter(
        (booking) => booking.eventId === event.id && booking.status === "CONFIRMED",
      ).length;
      let entry = rollup.get(event.categoryId);
      if (!entry) {
        entry = {
          categoryId: event.categoryId,
          name: event.category.name,
          slug: event.category.slug,
          events: 0,
          bookings: 0,
          tickets: 0,
          revenue: 0,
        };
        rollup.set(event.categoryId, entry);
      }
      entry.events += 1;
      entry.bookings += bookings;
      entry.tickets += sold;
      entry.revenue += revenue;
    }
    return [...rollup.values()].sort((left, right) => {
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      return left.name.localeCompare(right.name);
    });
  }

  async getMonthlyReport(params: { months: number }) {
    const rows = [...this.store.bookings.values()].filter(
      (booking) => booking.status === "CONFIRMED",
    );
    return bucketByMonth(rows, params.months);
  }

  async getDemandReport() {
    const rows = [...this.store.events.values()].map((event) =>
      fakeEventReportRow(this.store, event),
    );
    return {
      high: rows
        .filter((row) => demandBand(row.occupancy) === "HIGH")
        .sort((left, right) => right.occupancy - left.occupancy),
      low: rows
        .filter((row) => demandBand(row.occupancy) === "LOW")
        .sort((left, right) => left.occupancy - right.occupancy),
      thresholds: { high: HIGH_OCCUPANCY_THRESHOLD, low: LOW_OCCUPANCY_THRESHOLD },
    };
  }
}

function fakeEventReportRow(store: TestStore, event: TestEvent) {
  const sold = soldTicketsFor(store, event.id);
  const confirmed = [...store.bookings.values()].filter(
    (booking) => booking.eventId === event.id && booking.status === "CONFIRMED",
  );
  return {
    eventId: event.id,
    title: event.title,
    date: event.date.toISOString(),
    category: { ...event.category },
    totalTickets: event.totalTickets,
    bookings: confirmed.length,
    soldTickets: sold,
    revenue: confirmed.reduce((sum, booking) => sum + booking.totalPrice, 0),
    occupancy: occupancy(sold, event.totalTickets),
  };
}

function soldTicketsFor(store: TestStore, eventId: string): number {
  let sold = 0;
  for (const booking of store.bookings.values()) {
    if (booking.eventId === eventId && booking.status === "CONFIRMED") {
      sold += booking.quantity;
    }
  }
  return sold;
}

function serializeEvent(event: TestEvent, soldTickets = 0): EventResponse {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    date: event.date.toISOString(),
    location: event.location,
    totalTickets: event.totalTickets,
    availableTickets: event.availableTickets,
    price: event.price,
    imageUrl: event.imageUrl,
    status: event.status,
    suspendReason: event.suspendReason,
    organizerId: event.organizerId,
    category: { ...event.category },
    createdBy: event.createdBy,
    createdAt: event.createdAt.toISOString(),
    soldTickets,
    occupancy: event.totalTickets > 0 ? soldTickets / event.totalTickets : 0,
  };
}

function serializeCategory(category: TestCategory): CategoryResponse {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    isActive: category.isActive,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}

function serializeBooking(booking: TestBooking, event: TestEvent): BookingResponse {
  return {
    id: booking.id,
    eventId: booking.eventId,
    quantity: booking.quantity,
    totalPrice: booking.totalPrice,
    status: booking.status,
    event: {
      id: event.id,
      title: event.title,
      date: event.date.toISOString(),
      location: event.location,
      imageUrl: event.imageUrl,
    },
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

function serializeAdminBooking(
  booking: TestBooking,
  user: TestUser,
  event: TestEvent,
): AdminBookingResponse {
  return {
    id: booking.id,
    eventId: booking.eventId,
    userId: booking.userId,
    quantity: booking.quantity,
    totalPrice: booking.totalPrice,
    status: booking.status,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    event: {
      id: event.id,
      title: event.title,
      date: event.date.toISOString(),
      location: event.location,
    },
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

class FakeRecommendationService implements RecommendationServiceContract {
  constructor(private store: TestStore) {}

  async getRecommendations(userId: string, limit: number = 6, strategy: string = "auto") {
    if (!Number.isInteger(limit) || limit < 1 || limit > RECOMMENDATIONS_MAX_LIMIT) {
      throw new AppError(
        "Ліміт має бути цілим числом від 1 до 20",
        400,
        "VALIDATION_ERROR",
      );
    }
    if (
      strategy !== "auto" &&
      strategy !== "personalized" &&
      strategy !== "popularity" &&
      strategy !== "upcoming"
    ) {
      throw new AppError("Невідома стратегія", 400, "VALIDATION_ERROR");
    }

    const now = new Date();
    const interestIds = this.store.interests
      .filter((interest) => interest.userId === userId)
      .map((interest) => interest.categoryId);
    const keywords = this.store.keywords.get(userId) ?? null;
    const history = [...this.store.bookings.values()]
      .filter((booking) => booking.userId === userId && booking.status === "CONFIRMED")
      .map((booking) => {
        const event = this.store.events.get(booking.eventId)!;
        return {
          eventId: booking.eventId,
          categoryId: event.categoryId,
          title: event.title,
          description: event.description,
        };
      });

    const bookedEventIds = new Set(history.map((item) => item.eventId));
    const candidates = [...this.store.events.values()].filter(
      (event) =>
        event.status === "PUBLISHED" &&
        event.date.getTime() > now.getTime() &&
        event.availableTickets > 0 &&
        !bookedEventIds.has(event.id),
    );
    const maxConfirmed = candidates.reduce(
      (max, event) => Math.max(max, soldTicketsFor(this.store, event.id)),
      0,
    );

    const bookingsPerCategory = new Map<string, number>();
    for (const item of history) {
      bookingsPerCategory.set(
        item.categoryId,
        (bookingsPerCategory.get(item.categoryId) ?? 0) + 1,
      );
    }

    const context = buildRankContext({
      interests: interestIds,
      keywordTokens: tokenize(keywords ?? ""),
      historyTokens: [
        ...new Set(history.flatMap((item) => eventTokens(item.title, item.description))),
      ],
      bookingsPerCategory,
      totalConfirmed: history.length,
      now,
      maxConfirmedTickets: maxConfirmed,
    });

    const selected = selectStrategy({
      hasInterests: interestIds.length > 0,
      hasHistory: history.length > 0,
      requested: strategy,
    });

    const data = selected
      .rank(
        context,
        candidates.map((event) => ({
          id: event.id,
          categoryId: event.categoryId,
          title: event.title,
          description: event.description,
          date: event.date,
          totalTickets: event.totalTickets,
          availableTickets: event.availableTickets,
          confirmedTickets: soldTicketsFor(this.store, event.id),
        })),
      )
      .slice(0, limit)
      .map((ranked) => ({
        event: serializeEvent(
          this.store.events.get(ranked.event.id)!,
          soldTicketsFor(this.store, ranked.event.id),
        ),
        score: ranked.score,
        components: { ...ranked.components },
        reasons: [...ranked.reasons],
      }));

    return { data, strategy: selected.name };
  }

  async getInterests(userId: string) {
    return {
      categoryIds: this.store.interests
        .filter((interest) => interest.userId === userId)
        .map((interest) => interest.categoryId),
      keywords: this.store.keywords.get(userId) ?? null,
    };
  }

  async setInterests(userId: string, categoryIds: string[]) {
    const unique = [...new Set(categoryIds)];
    for (const categoryId of unique) {
      const category = this.store.categories.get(categoryId);
      if (!category) {
        throw new CategoryError("Категорію не знайдено", 404, "CATEGORY_INVALID");
      }
      if (!category.isActive) {
        throw new CategoryError(
          "Категорія неактивна і не може бути обрана як інтерес",
          400,
          "CATEGORY_INVALID",
        );
      }
    }
    this.store.interests = [
      ...this.store.interests.filter((interest) => interest.userId !== userId),
      ...[...new Set(unique)].sort().map((categoryId) => ({ userId, categoryId })),
    ];
    return { categoryIds: [...new Set(unique)].sort() };
  }

  async setPreferences(userId: string, keywords: string) {
    const trimmed = keywords.trim();
    if (trimmed.length > PREFERENCE_KEYWORDS_MAX_LENGTH) {
      throw new AppError(
        "Ключові слова мають містити не більше 500 символів",
        400,
        "VALIDATION_ERROR",
      );
    }
    const value = trimmed.length === 0 ? null : trimmed;
    if (value === null) {
      this.store.keywords.delete(userId);
    } else {
      this.store.keywords.set(userId, value);
    }
    return { keywords: value };
  }
}

class FakeOrganizerService implements OrganizerServiceContract {
  constructor(private store: TestStore) {}

  async submit(userId: string, message?: string): Promise<OrganizerRequestResponse> {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AppError("Користувача не знайдено", 404, "USER_NOT_FOUND");
    }
    if (user.role !== "USER") {
      throw new AppError(
        "Тільки користувачі з роллю USER можуть подавати заявку на роль організатора",
        403,
        "ORGANIZER_REQUEST_ROLE_INVALID",
      );
    }
    const pending = [...this.store.organizerRequests.values()].find(
      (request) => request.userId === userId && request.status === "PENDING",
    );
    if (pending) {
      throw new AppError(
        "У вас вже є активна заявка на роль організатора",
        409,
        "ORGANIZER_REQUEST_EXISTS",
      );
    }
    const request: TestOrganizerRequest = {
      id: crypto.randomUUID(),
      userId,
      status: "PENDING",
      message: message?.trim() ? message.trim() : null,
      reason: null,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
      decidedAt: null,
    };
    this.store.organizerRequests.set(request.id, request);
    return serializeOrganizerRequest(request);
  }

  async myRequest(userId: string): Promise<OrganizerRequestResponse | null> {
    const latest = [...this.store.organizerRequests.values()]
      .filter((request) => request.userId === userId)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0];
    return latest ? serializeOrganizerRequest(latest) : null;
  }

  async list(params: {
    page: number;
    limit: number;
    status?: OrganizerRequestStatus;
  }): Promise<{
    data: OrganizerRequestDetailResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    let requests = [...this.store.organizerRequests.values()].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    );
    if (params.status) {
      requests = requests.filter((request) => request.status === params.status);
    }
    const total = requests.length;
    const skip = (params.page - 1) * params.limit;
    return {
      data: requests.slice(skip, skip + params.limit).map((request) => {
        const user = this.store.users.get(request.userId)!;
        return serializeOrganizerRequestDetail(request, {
          id: user.id,
          name: user.name,
          email: user.email,
        });
      }),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async review(
    id: string,
    decision: "approve" | "reject",
    reason: string | undefined,
    reviewerId: string,
  ): Promise<OrganizerRequestResponse> {
    const request = this.store.organizerRequests.get(id);
    if (!request) {
      throw new AppError("Заявку не знайдено", 404, "ORGANIZER_REQUEST_NOT_FOUND");
    }
    if (request.status !== "PENDING") {
      throw new AppError("Заявка вже розглянута", 409, "ORGANIZER_REQUEST_NOT_PENDING");
    }
    const trimmed = reason?.trim() ? reason.trim() : null;
    if (decision === "reject") {
      if (!trimmed) {
        throw new AppError(
          "Для відхилення заявки потрібно вказати причину",
          400,
          "ORGANIZER_REQUEST_REASON_REQUIRED",
        );
      }
      request.status = "REJECTED";
      request.reason = trimmed;
      request.reviewedBy = reviewerId;
      request.reviewedAt = new Date();
      request.decidedAt = new Date();
      return serializeOrganizerRequest(request);
    }
    request.status = "APPROVED";
    request.reason = trimmed;
    request.reviewedBy = reviewerId;
    request.reviewedAt = new Date();
    request.decidedAt = new Date();
    // Re-check the applicant role inside the review (mirrors production):
    // only a current USER can be promoted.
    const applicant = this.store.users.get(request.userId);
    if (!applicant) {
      throw new AppError("Користувача не знайдено", 404, "USER_NOT_FOUND");
    }
    if (applicant.role !== "USER") {
      throw new AppError(
        "Тільки користувачі з роллю USER можуть отримати роль організатора",
        403,
        "ORGANIZER_REQUEST_ROLE_INVALID",
      );
    }
    this.store.users.get(request.userId)!.role = "ORGANIZER";
    return serializeOrganizerRequest(request);
  }

  async demote(userId: string): Promise<{
    userId: string;
    role: "USER";
    suspendedEvents: number;
  }> {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AppError("Користувача не знайдено", 404, "USER_NOT_FOUND");
    }
    if (user.role !== "ORGANIZER") {
      throw new AppError("Користувач не є організатором", 409, "USER_NOT_ORGANIZER");
    }
    user.role = "USER";
    let suspendedEvents = 0;
    for (const event of this.store.events.values()) {
      if (event.organizerId !== userId) continue;
      if (event.status === "DRAFT" || event.status === "PUBLISHED") {
        event.status = "SUSPENDED";
        event.suspendReason = DEMOTE_SUSPEND_REASON;
        suspendedEvents += 1;
      } else if (event.status === "SUSPENDED") {
        // Already suspended: keep the existing reason, still count the row.
        suspendedEvents += 1;
      }
    }
    return { userId, role: "USER" as const, suspendedEvents };
  }
}

function serializeOrganizerRequest(
  request: TestOrganizerRequest,
): OrganizerRequestResponse {
  return {
    id: request.id,
    userId: request.userId,
    status: request.status,
    message: request.message,
    reason: request.reason,
    reviewedBy: request.reviewedBy,
    reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
    createdAt: request.createdAt.toISOString(),
    decidedAt: request.decidedAt ? request.decidedAt.toISOString() : null,
  };
}

function serializeOrganizerRequestDetail(
  request: TestOrganizerRequest,
  user: { id: string; name: string; email: string },
): OrganizerRequestDetailResponse {
  return { ...serializeOrganizerRequest(request), user };
}

const store = new TestStore();
const tokenBlacklist = new InMemoryTokenBlacklist();
const dependencies: AppDependencies = {
  authService: new FakeAuthService(store, tokenBlacklist),
  eventsService: new FakeEventsService(store),
  categoriesService: new FakeCategoriesService(store),
  bookingsService: new FakeBookingsService(store),
  recommendationService: new FakeRecommendationService(store),
  adminService: new FakeAdminService(store),
  organizerService: new FakeOrganizerService(store),
  tokenBlacklist,
  healthService: new FakeHealthService(),
};

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp(dependencies);
  await app.ready();
});

beforeEach(() => {
  tokenBlacklist.reset();
  store.reset();
});

afterAll(async () => {
  await app.close();
});

export { app };
export type { TestStore, TestEvent, TestCategory, TestOrganizerRequest };
