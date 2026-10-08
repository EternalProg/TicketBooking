import {
  PersonalizedStrategy,
  PopularityStrategy,
  UpcomingStrategy,
  type RecommendationStrategy,
  type StrategyName,
} from "./strategies.js";

export type { StrategyName };

// Strategy selection rule (documented choice):
// - explicit `strategy` query override wins when provided (?strategy=upcoming
//   or popularity/personalized);
// - otherwise ("auto"): any signal (interests or confirmed history) selects
//   Personalized (affinity is simply 0 for interests-only users); users with
//   zero signals get the Popularity cold-start fallback.
export function selectStrategy(args: {
  hasInterests: boolean;
  hasHistory: boolean;
  requested?: string;
}): RecommendationStrategy {
  const requested = args.requested ?? "auto";
  if (requested === "upcoming") return new UpcomingStrategy();
  if (requested === "popularity") return new PopularityStrategy();
  if (requested === "personalized") return new PersonalizedStrategy();
  if (args.hasInterests || args.hasHistory) return new PersonalizedStrategy();
  return new PopularityStrategy();
}

export function strategyName(strategy: RecommendationStrategy): StrategyName {
  return strategy.name;
}
