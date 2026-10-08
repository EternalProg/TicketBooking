import type { BookingRepository } from "../../repositories/booking.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventRepository } from "../../repositories/event.repository.js";
import type { InterestRepository } from "../../repositories/interest.repository.js";
import type { RecommendationServiceContract } from "../../types/contracts.js";
import type { EventResponse } from "../../types/responses.js";
import type { ScoreComponents } from "../../domain/recommendation.js";
import { eventTokens } from "../../domain/recommendation.js";
import { tokenize } from "../../domain/tokenize.js";
import { buildRankContext, type RankableEvent, type StrategyName } from "./strategies.js";
import { selectStrategy } from "./strategy.factory.js";
import {
  cacheRecommendations,
  getCachedRecommendations,
  invalidateRecommendations,
} from "../../lib/redis.js";
import { AppError, CategoryError } from "../../domain/errors.js";

export const RECOMMENDATIONS_DEFAULT_LIMIT = 6;
export const RECOMMENDATIONS_MAX_LIMIT = 20;
export const PREFERENCE_KEYWORDS_MAX_LENGTH = 500;

export interface RecommendationItem {
  event: EventResponse;
  score: number;
  components: ScoreComponents;
  reasons: string[];
}

export interface RecommendationResult {
  data: RecommendationItem[];
  strategy: StrategyName;
}

export class RecommendationService implements RecommendationServiceContract {
  constructor(
    private interests: InterestRepository,
    private categories: CategoryRepository,
    private events: EventRepository,
    private bookings: BookingRepository,
  ) {}

  async getRecommendations(
    userId: string,
    limit: number = RECOMMENDATIONS_DEFAULT_LIMIT,
    strategyOverride: string = "auto",
  ): Promise<RecommendationResult> {
    const safeLimit = validateLimit(limit);
    const cacheKey = strategyOverride || "auto";

    const cached = await getCachedRecommendations<RecommendationResult>(
      userId,
      safeLimit,
      cacheKey,
    );
    if (cached) return cached;

    const now = new Date();
    const [interestIds, keywords, history, eligible] = await Promise.all([
      this.interests.listInterests(userId),
      this.interests.getKeywords(userId),
      this.bookings.findConfirmedByUser(userId),
      this.events.listEligible(now),
    ]);

    // Exclude events the user already holds a confirmed booking for.
    const bookedEventIds = new Set(history.map((item) => item.eventId));
    const candidates = eligible.filter((event) => !bookedEventIds.has(event.id));

    // Popularity denominator: most-booked event among the eligible set
    // (0 when nothing is booked yet — every popularity component is 0).
    const maxConfirmed = candidates.reduce(
      (max, event) => Math.max(max, event.soldTickets),
      0,
    );

    const bookingsPerCategory = new Map<string, number>();
    for (const item of history) {
      bookingsPerCategory.set(
        item.categoryId,
        (bookingsPerCategory.get(item.categoryId) ?? 0) + 1,
      );
    }

    const keywordTokens = tokenize(keywords ?? "");
    const historyTokens = [
      ...new Set(history.flatMap((item) => eventTokens(item.title, item.description))),
    ];

    const context = buildRankContext({
      interests: interestIds,
      keywordTokens,
      historyTokens,
      bookingsPerCategory,
      totalConfirmed: history.length,
      now,
      maxConfirmedTickets: maxConfirmed,
    });

    const strategy = selectStrategy({
      hasInterests: interestIds.length > 0,
      hasHistory: history.length > 0,
      requested: cacheKey,
    });

    const rankable: RankableEvent[] = candidates.map((event) => ({
      id: event.id,
      categoryId: event.category.id,
      title: event.title,
      description: event.description,
      date: new Date(event.date),
      totalTickets: event.totalTickets,
      availableTickets: event.availableTickets,
      confirmedTickets: event.soldTickets,
    }));
    const byId = new Map(eligible.map((event) => [event.id, event]));

    const data: RecommendationItem[] = strategy
      .rank(context, rankable)
      .slice(0, safeLimit)
      .map((ranked) => ({
        event: byId.get(ranked.event.id) as EventResponse,
        score: ranked.score,
        components: ranked.components,
        reasons: ranked.reasons,
      }));

    const result: RecommendationResult = { data, strategy: strategy.name };
    await cacheRecommendations(userId, safeLimit, cacheKey, result);
    return result;
  }

  async getInterests(
    userId: string,
  ): Promise<{ categoryIds: string[]; keywords: string | null }> {
    const [categoryIds, keywords] = await Promise.all([
      this.interests.listInterests(userId),
      this.interests.getKeywords(userId),
    ]);
    return { categoryIds, keywords };
  }

  async setInterests(
    userId: string,
    categoryIds: string[],
  ): Promise<{ categoryIds: string[] }> {
    const unique = [...new Set(categoryIds)];
    for (const categoryId of unique) {
      const category = await this.categories.findById(categoryId);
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
    const saved = await this.interests.setInterests(userId, unique);
    await invalidateRecommendations(userId);
    return { categoryIds: saved };
  }

  async setPreferences(
    userId: string,
    keywords: string,
  ): Promise<{ keywords: string | null }> {
    const trimmed = keywords.trim();
    if (trimmed.length > PREFERENCE_KEYWORDS_MAX_LENGTH) {
      throw new AppError(
        `Ключові слова мають містити не більше ${PREFERENCE_KEYWORDS_MAX_LENGTH} символів`,
        400,
        "VALIDATION_ERROR",
      );
    }
    const value = trimmed.length === 0 ? null : trimmed;
    await this.interests.setKeywords(userId, value);
    await invalidateRecommendations(userId);
    return { keywords: value };
  }
}

function validateLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > RECOMMENDATIONS_MAX_LIMIT) {
    throw new AppError(
      `Ліміт має бути цілим числом від 1 до ${RECOMMENDATIONS_MAX_LIMIT}`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return limit;
}
