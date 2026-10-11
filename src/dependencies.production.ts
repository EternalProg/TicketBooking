import { prisma } from "./lib/prisma.js";
import { getRedis } from "./lib/redis.js";
import type {
  AppDependencies,
  HealthServiceContract,
  TokenBlacklist,
} from "./types/contracts.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { EventsService } from "./modules/events/events.service.js";
import { CategoriesService } from "./modules/categories/categories.service.js";
import { BookingsService } from "./modules/bookings/bookings.service.js";
import { AdminService } from "./modules/admin/admin.service.js";
import { OrganizerService } from "./modules/organizers/organizer.service.js";
import { PrismaUserRepository } from "./repositories/user.repository.js";
import { PrismaEventRepository } from "./repositories/event.repository.js";
import { PrismaBookingRepository } from "./repositories/booking.repository.js";
import { PrismaOrganizerRequestRepository } from "./repositories/organizer-request.repository.js";
import { PrismaCategoryRepository } from "./repositories/category.repository.js";
import { PrismaInterestRepository } from "./repositories/interest.repository.js";
import { PrismaReportRepository } from "./repositories/report.repository.js";
import { RecommendationService } from "./modules/recommendations/recommendation.service.js";
import {
  BookingObserver,
  createEventCacheSubscriber,
  createRecommendationCacheSubscriber,
} from "./observers/booking.observer.js";
import { blacklistToken, isTokenBlacklisted } from "./lib/redis.js";

class RedisTokenBlacklist implements TokenBlacklist {
  async blacklist(jti: string, ttlSeconds: number): Promise<void> {
    await blacklistToken(jti, ttlSeconds);
  }

  async isBlacklisted(jti: string): Promise<boolean> {
    return isTokenBlacklisted(jti);
  }
}

class ProductionHealthService implements HealthServiceContract {
  async getStatus() {
    const checks: Record<string, string> = { server: "ok" };

    try {
      await prisma.$queryRawUnsafe("SELECT 1");
      checks.database = "ok";
    } catch {
      checks.database = "error";
    }

    try {
      const redis = getRedis();
      if (redis.status === "ready") {
        await redis.ping();
        checks.redis = "ok";
      } else {
        checks.redis = "disconnected";
      }
    } catch {
      checks.redis = "error";
    }

    return {
      status: Object.values(checks).every((value) => value === "ok") ? "ok" : "degraded",
      checks,
      timestamp: new Date().toISOString(),
    } as const;
  }
}

export function createProductionDependencies(): AppDependencies {
  const tokenBlacklist = new RedisTokenBlacklist();

  const observer = new BookingObserver();
  observer.subscribe(createEventCacheSubscriber());
  observer.subscribe(createRecommendationCacheSubscriber());

  const userRepository = new PrismaUserRepository();
  const eventRepository = new PrismaEventRepository();
  const bookingRepository = new PrismaBookingRepository();
  const organizerRequestRepository = new PrismaOrganizerRequestRepository();
  const categoryRepository = new PrismaCategoryRepository();
  const interestRepository = new PrismaInterestRepository();
  const reportRepository = new PrismaReportRepository();

  return {
    authService: new AuthService(userRepository, tokenBlacklist),
    eventsService: new EventsService(eventRepository, categoryRepository, observer),
    categoriesService: new CategoriesService(categoryRepository, observer),
    bookingsService: new BookingsService(bookingRepository, observer),
    recommendationService: new RecommendationService(
      interestRepository,
      categoryRepository,
      eventRepository,
      bookingRepository,
    ),
    adminService: new AdminService(reportRepository),
    organizerService: new OrganizerService(organizerRequestRepository, observer),
    tokenBlacklist,
    healthService: new ProductionHealthService(),
  };
}
