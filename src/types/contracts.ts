import type {
  Role,
  EventStatus,
  EventResponse,
  CategoryResponse,
  BookingResponse,
  AdminBookingResponse,
  HealthStatus,
} from "./responses.js";

export interface TokenBlacklist {
  blacklist(jti: string, ttlSeconds: number): Promise<void>;
  isBlacklisted(jti: string): Promise<boolean>;
}

export interface HealthServiceContract {
  getStatus(): Promise<HealthStatus>;
}

export interface AuthServiceContract {
  register(data: { email: string; password: string; name: string }): Promise<{
    id: string;
    email: string;
    name: string;
    role: Role;
  }>;
  login(data: { email: string; password: string }): Promise<{
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      email: string;
      name: string;
      role: Role;
    };
  }>;
  refreshToken(refreshToken: string): Promise<{ accessToken: string }>;
  logout(jti: string, ttlSeconds: number): Promise<void>;
  getMe(userId: string): Promise<{
    id: string;
    email: string;
    name: string;
    role: Role;
    createdAt: string;
  }>;
}

export interface EventsServiceContract {
  list(params: {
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
  }): Promise<{
    data: EventResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  getById(id: string, isAdmin?: boolean): Promise<EventResponse | null>;
  create(data: {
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
  }): Promise<EventResponse>;
  update(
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
  ): Promise<EventResponse | null>;
  delete(id: string): Promise<boolean>;
}

export interface CategoriesServiceContract {
  list(isAdmin?: boolean): Promise<CategoryResponse[]>;
  create(data: { name: string; slug: string }): Promise<CategoryResponse>;
  update(
    id: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<CategoryResponse | null>;
  delete(id: string): Promise<boolean>;
}

export interface BookingsServiceContract {
  create(userId: string, eventId: string, quantity: number): Promise<BookingResponse>;
  findByUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{
    data: BookingResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  findById(id: string, userId: string): Promise<BookingResponse | null>;
  cancel(id: string, userId: string): Promise<{ id: string; status: "CANCELLED" }>;
  findAllAdmin(params: {
    page: number;
    limit: number;
    eventId?: string;
    status?: string;
  }): Promise<{
    data: AdminBookingResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
}

export interface AdminServiceContract {
  getStats(): Promise<{
    totalUsers: number;
    totalEvents: number;
    totalBookings: number;
    confirmedBookings: number;
    cancelledBookings: number;
    totalRevenue: number;
  }>;
}

export interface AppDependencies {
  authService: AuthServiceContract;
  eventsService: EventsServiceContract;
  categoriesService: CategoriesServiceContract;
  bookingsService: BookingsServiceContract;
  adminService: AdminServiceContract;
  tokenBlacklist: TokenBlacklist;
  healthService: HealthServiceContract;
}
