import type {
  Role,
  EventStatus,
  EventResponse,
  CategoryResponse,
  BookingResponse,
  AdminBookingResponse,
  OrganizerRequestStatus,
  OrganizerRequestResponse,
  OrganizerRequestDetailResponse,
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

export interface EventRequester {
  userId: string;
  role: Role;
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
    scope?: "public" | "own";
    isAdmin?: boolean;
    requester?: EventRequester;
  }): Promise<{
    data: EventResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  getById(
    id: string,
    isAdmin?: boolean,
    requesterId?: string,
  ): Promise<EventResponse | null>;
  create(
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
  ): Promise<EventResponse>;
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
    auth?: EventRequester,
  ): Promise<EventResponse | null>;
  suspend(id: string, reason: string): Promise<EventResponse | null>;
  delete(id: string, auth?: EventRequester): Promise<boolean>;
}

export interface OrganizerServiceContract {
  submit(userId: string, message?: string): Promise<OrganizerRequestResponse>;
  myRequest(userId: string): Promise<OrganizerRequestResponse | null>;
  list(params: {
    page: number;
    limit: number;
    status?: OrganizerRequestStatus;
  }): Promise<{
    data: OrganizerRequestDetailResponse[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>;
  review(
    id: string,
    decision: "approve" | "reject",
    reason: string | undefined,
    reviewerId: string,
  ): Promise<OrganizerRequestResponse>;
  demote(userId: string): Promise<{
    userId: string;
    role: "USER";
    suspendedEvents: number;
  }>;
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

export type ReportSort = "occupancy" | "revenue" | "bookings";

export interface SummaryReport {
  totalUsers: number;
  totalEvents: number;
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  ticketsSold: number;
  totalRevenue: number;
}

export interface EventReportRow {
  eventId: string;
  title: string;
  date: string;
  category: { id: string; name: string; slug: string };
  totalTickets: number;
  bookings: number;
  soldTickets: number;
  revenue: number;
  occupancy: number;
}

export interface EventReport {
  data: EventReportRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface CategoryReportRow {
  categoryId: string;
  name: string;
  slug: string;
  events: number;
  bookings: number;
  tickets: number;
  revenue: number;
}

export interface MonthlyReportRow {
  month: string;
  bookings: number;
  tickets: number;
  revenue: number;
}

export interface DemandReport {
  high: EventReportRow[];
  low: EventReportRow[];
  thresholds: { high: number; low: number };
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
  getSummary(params: { dateFrom?: string; dateTo?: string }): Promise<SummaryReport>;
  getEventReport(params: {
    page: number;
    limit: number;
    sort: ReportSort;
  }): Promise<EventReport>;
  getCategoryReport(): Promise<CategoryReportRow[]>;
  getMonthlyReport(params: { months: number }): Promise<MonthlyReportRow[]>;
  getDemandReport(): Promise<DemandReport>;
}

export interface RecommendationsServiceContract {
  getRecommendations(
    userId: string,
    limit?: number,
    strategy?: string,
  ): Promise<{
    data: Array<{
      event: EventResponse;
      score: number;
      components: {
        interestCategoryMatch: number;
        historyAffinity: number;
        textSimilarity: number;
        popularity: number;
        dateProximity: number;
        capacityRatio: number;
      };
      reasons: string[];
    }>;
    strategy: "personalized" | "popularity" | "upcoming";
  }>;
  getInterests(
    userId: string,
  ): Promise<{ categoryIds: string[]; keywords: string | null }>;
  setInterests(userId: string, categoryIds: string[]): Promise<{ categoryIds: string[] }>;
  setPreferences(userId: string, keywords: string): Promise<{ keywords: string | null }>;
}

export type RecommendationServiceContract = RecommendationsServiceContract;

export interface AppDependencies {
  authService: AuthServiceContract;
  eventsService: EventsServiceContract;
  categoriesService: CategoriesServiceContract;
  bookingsService: BookingsServiceContract;
  recommendationService: RecommendationServiceContract;
  adminService: AdminServiceContract;
  organizerService: OrganizerServiceContract;
  tokenBlacklist: TokenBlacklist;
  healthService: HealthServiceContract;
}
