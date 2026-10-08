import { tokenize } from "./tokenize.js";

// Approved Phase 7 ranking formula. Single source of truth for weights —
// every component is normalized to 0..1 before weighting.
export const RECOMMENDATION_WEIGHTS = {
  interest: 0.35,
  history: 0.2,
  text: 0.15,
  popularity: 0.15,
  recency: 0.1,
  capacity: 0.05,
} as const;

// Horizon (days) for the date-proximity component: events 90+ days out
// score 0 on recency, events today score ~1.
export const RECENCY_HORIZON_DAYS = 90;

export interface ScoreComponents {
  interestCategoryMatch: number;
  historyAffinity: number;
  textSimilarity: number;
  popularity: number;
  dateProximity: number;
  capacityRatio: number;
}

export interface ScoredEvent {
  score: number;
  components: ScoreComponents;
}

// 1 when the event's category is among the user's interests, else 0.
export function interestCategoryMatch(
  categoryId: string,
  interests: readonly string[],
): number {
  return interests.includes(categoryId) ? 1 : 0;
}

// Share of the user's confirmed bookings in this category (0 when the
// user has no confirmed history).
export function historyAffinity(
  categoryId: string,
  bookingsPerCategory: ReadonlyMap<string, number>,
  totalConfirmed: number,
): number {
  if (totalConfirmed <= 0) return 0;
  return (bookingsPerCategory.get(categoryId) ?? 0) / totalConfirmed;
}

// Jaccard similarity between user tokens (interests-derived keywords +
// preference keywords + history tokens) and event tokens, 0..1.
export function textSimilarity(
  userTokens: readonly string[],
  eventTokens: readonly string[],
): number {
  if (userTokens.length === 0 || eventTokens.length === 0) return 0;
  const userSet = new Set(userTokens);
  let intersection = 0;
  for (const token of new Set(eventTokens)) {
    if (userSet.has(token)) intersection += 1;
  }
  const union = new Set([...userTokens, ...eventTokens]).size;
  return union === 0 ? 0 : intersection / union;
}

// Event's confirmed-ticket count relative to the most-booked eligible
// event (0 when nothing is booked yet).
export function popularityScore(confirmedTickets: number, maxEligible: number): number {
  if (maxEligible <= 0) return 0;
  return Math.min(1, Math.max(0, confirmedTickets / maxEligible));
}

// 1 for events happening now, decaying linearly to 0 at the horizon.
// Past events yield 0 (they are filtered out before scoring anyway).
export function dateProximity(
  eventDate: Date,
  now: Date,
  horizonDays: number = RECENCY_HORIZON_DAYS,
): number {
  const daysUntil = (eventDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  if (daysUntil <= 0) return 0;
  return 1 - Math.min(daysUntil, horizonDays) / horizonDays;
}

// Share of tickets still available (0 when the event has no capacity).
export function capacityRatio(availableTickets: number, totalTickets: number): number {
  if (totalTickets <= 0) return 0;
  return Math.min(1, Math.max(0, availableTickets / totalTickets));
}

export function eventTokens(title: string, description: string): string[] {
  return tokenize(`${title} ${description}`);
}

export function scoreEvent(components: ScoreComponents): ScoredEvent {
  const score =
    components.interestCategoryMatch * RECOMMENDATION_WEIGHTS.interest +
    components.historyAffinity * RECOMMENDATION_WEIGHTS.history +
    components.textSimilarity * RECOMMENDATION_WEIGHTS.text +
    components.popularity * RECOMMENDATION_WEIGHTS.popularity +
    components.dateProximity * RECOMMENDATION_WEIGHTS.recency +
    components.capacityRatio * RECOMMENDATION_WEIGHTS.capacity;
  return { score, components };
}

// Builds 1-3 Ukrainian explanation strings, ordered by signal strength.
// Falls back to a generic line so the list is never empty.
export function buildReasons(args: {
  components: ScoreComponents;
  historyBookingsInCategory: number;
  soldTickets: number;
}): string[] {
  const reasons: string[] = [];
  if (args.components.interestCategoryMatch === 1) {
    reasons.push("Збігається з вашими інтересами");
  }
  if (args.components.historyAffinity > 0) {
    reasons.push(`Ви вже відвідували подібні події (${args.historyBookingsInCategory})`);
  }
  if (args.components.textSimilarity > 0) {
    reasons.push("Схожа на події, які вам подобаються");
  }
  if (args.components.popularity >= 0.5 && args.soldTickets > 0) {
    reasons.push("Популярна подія серед інших користувачів");
  }
  if (args.components.dateProximity >= 0.8) {
    reasons.push("Відбудеться незабаром");
  }
  if (reasons.length === 0) {
    reasons.push("Підібрано для вас");
  }
  return reasons.slice(0, 3);
}
