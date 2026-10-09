/**
 * Typed client for recommendations, interests, and preferences.
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - `GET /api/recommendations?limit&strategy` — query `limit` 1..20
 *   (default 6), `strategy` in `auto|personalized|popularity|upcoming`
 *   (`recommendation.schema.ts:4-7`); `200 { data, strategy }` where each
 *   item is `{ event, score, components, reasons[1..3] }` and `strategy` is
 *   the *resolved* `"personalized" | "popularity" | "upcoming"` — never
 *   `"auto"` (`recommendationsResponseSchema`, `schema:25-28`).
 *   `event` is the full event response (`eventResponseSchema`), so the
 *   frontend reuses `EventItem` from `./events.ts`.
 * - Cold-start rule (`strategy.factory.ts:11-28`): an explicit `strategy`
 *   override always wins; otherwise (`auto`) any signal (interests or
 *   confirmed history) selects `personalized`, while users with zero
 *   signals get the `popularity` fallback.
 * - Score is a weighted sum of 0..1 components with weights summing to 1
 *   (`src/domain/recommendation.ts:5-12,96-105`), so `score` is in 0..1
 *   and the UI renders it as a percent.
 * - Reasons are 1–3 ready-made Ukrainian strings (`buildReasons`,
 *   `recommendation.ts:107-134`) — rendered verbatim as chips.
 * - `GET /api/me/interests` → `{ categoryIds, keywords }`
 *   (`interestsResponseSchema`, `schema:30-33`).
 * - `PUT /api/me/interests` — body `{ categoryIds }` (max 50 ids, each must
 *   be an *active* category or `4xx CATEGORY_INVALID`);
 *   returns the fresh interests (`recommendation.controller.ts:38-48`).
 * - `PATCH /api/me/preferences` — body `{ keywords }` (max 500 chars,
 *   empty string clears); returns `{ keywords: string | null }`
 *   (`recommendation.controller.ts:50-59`,
 *   `recommendation.service.ts:166-182`).
 */

import { api } from "./api.ts";
import type { EventItem } from "./events.ts";

/** Strategy resolved by the backend — `"auto"` never appears in responses. */
export type RecommendationStrategy = "personalized" | "popularity" | "upcoming";

/** Strategy values accepted by `GET /api/recommendations`. */
export type RecommendationStrategyQuery = RecommendationStrategy | "auto";

export interface ScoreComponents {
  interestCategoryMatch: number;
  historyAffinity: number;
  textSimilarity: number;
  popularity: number;
  dateProximity: number;
  capacityRatio: number;
}

export interface RecommendationItem {
  event: EventItem;
  score: number;
  components: ScoreComponents;
  reasons: string[];
}

export interface RecommendationsResponse {
  data: RecommendationItem[];
  strategy: RecommendationStrategy;
}

export interface Interests {
  categoryIds: string[];
  keywords: string | null;
}

/** GET /api/recommendations — ranked events with the resolved strategy. */
export function getRecommendations(params?: {
  limit?: number;
  strategy?: RecommendationStrategyQuery;
}): Promise<RecommendationsResponse> {
  const query = new URLSearchParams();
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.strategy !== undefined) query.set("strategy", params.strategy);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<RecommendationsResponse>(`/api/recommendations${suffix}`);
}

/** GET /api/me/interests — current category interests + keywords. */
export function getInterests(): Promise<Interests> {
  return api.get<Interests>("/api/me/interests");
}

/** PUT /api/me/interests — replace category interests, returns fresh state. */
export function setInterests(categoryIds: string[]): Promise<Interests> {
  return api.put<Interests>("/api/me/interests", { categoryIds });
}

/** PATCH /api/me/preferences — set keywords (empty clears), returns them. */
export function updatePreferences(
  keywords: string,
): Promise<{ keywords: string | null }> {
  return api.patch<{ keywords: string | null }>("/api/me/preferences", { keywords });
}
