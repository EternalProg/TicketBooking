import {
  buildReasons,
  capacityRatio,
  dateProximity,
  eventTokens,
  historyAffinity,
  interestCategoryMatch,
  popularityScore,
  scoreEvent,
  textSimilarity,
  type ScoreComponents,
} from "../../domain/recommendation.js";

export type StrategyName = "personalized" | "popularity" | "upcoming";

export interface RankableEvent {
  id: string;
  categoryId: string;
  title: string;
  description: string;
  date: Date;
  totalTickets: number;
  availableTickets: number;
  confirmedTickets: number;
}

export interface RankContext {
  interests: readonly string[];
  userTokens: readonly string[];
  bookingsPerCategory: ReadonlyMap<string, number>;
  totalConfirmed: number;
  historyBookingsByCategory(categoryId: string): number;
  now: Date;
  maxConfirmedTickets: number;
}

export interface RankedEvent {
  event: RankableEvent;
  score: number;
  components: ScoreComponents;
  reasons: string[];
}

export interface RecommendationStrategy {
  readonly name: StrategyName;
  rank(context: RankContext, events: RankableEvent[]): RankedEvent[];
}

export function buildRankContext(args: {
  interests: readonly string[];
  keywordTokens: readonly string[];
  historyTokens: readonly string[];
  bookingsPerCategory: ReadonlyMap<string, number>;
  totalConfirmed: number;
  now: Date;
  maxConfirmedTickets: number;
}): RankContext {
  const userTokens = [...new Set([...args.keywordTokens, ...args.historyTokens])];
  return {
    interests: args.interests,
    userTokens,
    bookingsPerCategory: args.bookingsPerCategory,
    totalConfirmed: args.totalConfirmed,
    historyBookingsByCategory: (categoryId: string) =>
      args.bookingsPerCategory.get(categoryId) ?? 0,
    now: args.now,
    maxConfirmedTickets: args.maxConfirmedTickets,
  };
}

function scoreRankable(
  context: RankContext,
  event: RankableEvent,
): { score: number; components: ScoreComponents; reasons: string[] } {
  const components: ScoreComponents = {
    interestCategoryMatch: interestCategoryMatch(event.categoryId, context.interests),
    historyAffinity: historyAffinity(
      event.categoryId,
      context.bookingsPerCategory,
      context.totalConfirmed,
    ),
    textSimilarity: textSimilarity(
      context.userTokens,
      eventTokens(event.title, event.description),
    ),
    popularity: popularityScore(event.confirmedTickets, context.maxConfirmedTickets),
    dateProximity: dateProximity(event.date, context.now),
    capacityRatio: capacityRatio(event.availableTickets, event.totalTickets),
  };
  const { score } = scoreEvent(components);
  const reasons = buildReasons({
    components,
    historyBookingsInCategory: context.historyBookingsByCategory(event.categoryId),
    soldTickets: event.confirmedTickets,
  });
  return { score, components, reasons };
}

// Full weighted formula; events ordered by score descending.
export class PersonalizedStrategy implements RecommendationStrategy {
  readonly name: StrategyName = "personalized";

  rank(context: RankContext, events: RankableEvent[]): RankedEvent[] {
    return events
      .map((event) => ({ event, ...scoreRankable(context, event) }))
      .sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        return left.event.date.getTime() - right.event.date.getTime();
      });
  }
}

// Cold-start fallback: same components/scores attached for a stable
// response shape, but ordered by popularity then soonest date.
export class PopularityStrategy implements RecommendationStrategy {
  readonly name: StrategyName = "popularity";

  rank(context: RankContext, events: RankableEvent[]): RankedEvent[] {
    return events
      .map((event) => ({ event, ...scoreRankable(context, event) }))
      .sort((left, right) => {
        if (right.components.popularity !== left.components.popularity) {
          return right.components.popularity - left.components.popularity;
        }
        return left.event.date.getTime() - right.event.date.getTime();
      });
  }
}

// Soonest-first ordering (then most available capacity); same score payload.
export class UpcomingStrategy implements RecommendationStrategy {
  readonly name: StrategyName = "upcoming";

  rank(context: RankContext, events: RankableEvent[]): RankedEvent[] {
    return events
      .map((event) => ({ event, ...scoreRankable(context, event) }))
      .sort((left, right) => {
        if (right.components.dateProximity !== left.components.dateProximity) {
          return right.components.dateProximity - left.components.dateProximity;
        }
        return right.components.capacityRatio - left.components.capacityRatio;
      });
  }
}
