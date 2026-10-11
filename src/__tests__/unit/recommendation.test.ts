import { describe, it, expect } from "vitest";
import {
  RECOMMENDATION_WEIGHTS,
  RECENCY_HORIZON_DAYS,
  buildReasons,
  capacityRatio,
  dateProximity,
  historyAffinity,
  interestCategoryMatch,
  popularityScore,
  scoreEvent,
  textSimilarity,
} from "../../domain/recommendation.js";
import {
  PersonalizedStrategy,
  PopularityStrategy,
  UpcomingStrategy,
  buildRankContext,
  type RankableEvent,
} from "../../modules/recommendations/strategies.js";
import { selectStrategy } from "../../modules/recommendations/strategy.factory.js";
import { RecommendationService } from "../../modules/recommendations/recommendation.service.js";
import type { InterestRepository } from "../../repositories/interest.repository.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventRepository } from "../../repositories/event.repository.js";
import type { BookingRepository } from "../../repositories/booking.repository.js";
import type { EventResponse } from "../../types/responses.js";

describe("RECOMMENDATION_WEIGHTS", () => {
  it("pins the approved formula weights summing to 1", () => {
    expect(RECOMMENDATION_WEIGHTS).toEqual({
      interest: 0.35,
      history: 0.2,
      text: 0.15,
      popularity: 0.15,
      recency: 0.1,
      capacity: 0.05,
    });
    const total = Object.values(RECOMMENDATION_WEIGHTS).reduce(
      (sum, weight) => sum + weight,
      0,
    );
    expect(total).toBeCloseTo(1, 12);
  });
});

describe("scoreEvent — hand-computed fixture", () => {
  // Fixture arithmetic (weights 0.35 / 0.20 / 0.15 / 0.15 / 0.10 / 0.05):
  //   interest:   category match            => 1      * 0.35 = 0.35
  //   history:    1 of 4 confirmed bookings => 0.25  * 0.20 = 0.05
  //   text:      {концерт,київ} vs {концерт,львів} => 1/3 * 0.15 = 0.05
  //   popularity: 6 of max 12 confirmed    => 0.5    * 0.15 = 0.075
  //   recency:   45 of 90 days             => 0.5    * 0.10 = 0.05
  //   capacity:  30 of 100 tickets         => 0.3    * 0.05 = 0.015
  //   total = 0.35 + 0.05 + 0.05 + 0.075 + 0.05 + 0.015 = 0.59
  const now = new Date("2026-10-01T12:00:00Z");
  const eventDate = new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000);

  const components = {
    interestCategoryMatch: interestCategoryMatch("cat-music", ["cat-music"]),
    historyAffinity: historyAffinity("cat-music", new Map([["cat-music", 1]]), 4),
    textSimilarity: textSimilarity(["концерт", "київ"], ["концерт", "львів"]),
    popularity: popularityScore(6, 12),
    dateProximity: dateProximity(eventDate, now, RECENCY_HORIZON_DAYS),
    capacityRatio: capacityRatio(30, 100),
  };

  it("computes each normalized component", () => {
    expect(components.interestCategoryMatch).toBe(1);
    expect(components.historyAffinity).toBe(0.25);
    expect(components.textSimilarity).toBeCloseTo(1 / 3, 12);
    expect(components.popularity).toBe(0.5);
    expect(components.dateProximity).toBe(0.5);
    expect(components.capacityRatio).toBeCloseTo(0.3, 12);
  });

  it("matches the hand-computed total score of 0.59", () => {
    expect(scoreEvent(components).score).toBeCloseTo(0.59, 10);
  });
});

describe("component edge cases", () => {
  const now = new Date("2026-10-01T12:00:00Z");

  it("interest match is binary", () => {
    expect(interestCategoryMatch("a", ["a", "b"])).toBe(1);
    expect(interestCategoryMatch("c", ["a", "b"])).toBe(0);
  });

  it("history affinity is 0 without confirmed history", () => {
    expect(historyAffinity("a", new Map(), 0)).toBe(0);
    expect(historyAffinity("missing", new Map([["a", 2]]), 2)).toBe(0);
  });

  it("text similarity is 0 on empty token sets", () => {
    expect(textSimilarity([], ["a"])).toBe(0);
    expect(textSimilarity(["a"], [])).toBe(0);
    expect(textSimilarity(["a"], ["a"])).toBe(1);
  });

  it("popularity is 0 when nothing is booked yet", () => {
    expect(popularityScore(0, 0)).toBe(0);
    expect(popularityScore(5, 0)).toBe(0);
  });

  it("date proximity decays to 0 at/past the horizon and for past events", () => {
    expect(dateProximity(new Date(now.getTime() + 90 * 86400000), now)).toBe(0);
    expect(dateProximity(new Date(now.getTime() + 200 * 86400000), now)).toBe(0);
    expect(dateProximity(new Date(now.getTime() - 86400000), now)).toBe(0);
  });

  it("capacity ratio is 0 for zero-capacity events", () => {
    expect(capacityRatio(0, 0)).toBe(0);
    expect(capacityRatio(5, 10)).toBe(0.5);
  });
});

describe("buildReasons", () => {
  const base = {
    interestCategoryMatch: 0,
    historyAffinity: 0,
    textSimilarity: 0,
    popularity: 0,
    dateProximity: 0,
    capacityRatio: 0,
  };

  it("emits 1-3 Ukrainian reasons ordered by signal", () => {
    const reasons = buildReasons({
      components: {
        ...base,
        interestCategoryMatch: 1,
        historyAffinity: 0.5,
        textSimilarity: 0.2,
        popularity: 0.9,
        dateProximity: 0.95,
      },
      historyBookingsInCategory: 2,
      soldTickets: 90,
    });
    expect(reasons.length).toBeGreaterThanOrEqual(1);
    expect(reasons.length).toBeLessThanOrEqual(3);
    expect(reasons[0]).toBe("Збігається з вашими інтересами");
    for (const reason of reasons) {
      expect(typeof reason).toBe("string");
      expect(reason.length).toBeGreaterThan(0);
    }
  });

  it("falls back to a generic line when no signal fires", () => {
    expect(
      buildReasons({ components: base, historyBookingsInCategory: 0, soldTickets: 0 }),
    ).toEqual(["Підібрано для вас"]);
  });
});

function makeEvent(overrides: Partial<RankableEvent> = {}): RankableEvent {
  return {
    id: "event",
    categoryId: "cat-a",
    title: "Title",
    description: "Description",
    date: new Date("2028-06-01T18:00:00Z"),
    totalTickets: 100,
    availableTickets: 50,
    confirmedTickets: 10,
    ...overrides,
  };
}

describe("strategies", () => {
  const context = buildRankContext({
    interests: ["cat-a"],
    keywordTokens: [],
    historyTokens: [],
    bookingsPerCategory: new Map(),
    totalConfirmed: 0,
    now: new Date("2026-10-01T12:00:00Z"),
    maxConfirmedTickets: 10,
  });

  it("personalized orders by weighted score descending", () => {
    const strategy = new PersonalizedStrategy();
    expect(strategy.name).toBe("personalized");
    const ranked = strategy.rank(context, [
      makeEvent({ id: "other", categoryId: "cat-b", confirmedTickets: 0 }),
      makeEvent({ id: "match", categoryId: "cat-a", confirmedTickets: 0 }),
    ]);
    expect(ranked.map((item) => item.event.id)).toEqual(["match", "other"]);
  });

  it("popularity orders by popularity then soonest date", () => {
    const strategy = new PopularityStrategy();
    expect(strategy.name).toBe("popularity");
    const ranked = strategy.rank(context, [
      makeEvent({
        id: "later-popular",
        categoryId: "cat-b",
        confirmedTickets: 10,
        date: new Date("2028-09-01T18:00:00Z"),
      }),
      makeEvent({
        id: "sooner-popular",
        categoryId: "cat-b",
        confirmedTickets: 10,
        date: new Date("2028-05-01T18:00:00Z"),
      }),
      makeEvent({ id: "unpopular", categoryId: "cat-b", confirmedTickets: 0 }),
    ]);
    expect(ranked.map((item) => item.event.id)).toEqual([
      "sooner-popular",
      "later-popular",
      "unpopular",
    ]);
  });

  it("upcoming orders by soonest date then capacity", () => {
    const strategy = new UpcomingStrategy();
    expect(strategy.name).toBe("upcoming");
    // Both dates sit inside the 90-day recency horizon so proximity differs.
    const ranked = strategy.rank(context, [
      makeEvent({ id: "later", date: new Date("2026-11-10T12:00:00Z") }),
      makeEvent({ id: "sooner", date: new Date("2026-10-11T12:00:00Z") }),
    ]);
    expect(ranked.map((item) => item.event.id)).toEqual(["sooner", "later"]);
  });
});

describe("selectStrategy factory", () => {
  it("selects personalized when interests exist but history is empty", () => {
    expect(selectStrategy({ hasInterests: true, hasHistory: false }).name).toBe(
      "personalized",
    );
  });

  it("selects personalized when only history exists", () => {
    expect(selectStrategy({ hasInterests: false, hasHistory: true }).name).toBe(
      "personalized",
    );
  });

  it("falls back to popularity for users with zero signals", () => {
    expect(selectStrategy({ hasInterests: false, hasHistory: false }).name).toBe(
      "popularity",
    );
  });

  it("honors the explicit upcoming override", () => {
    expect(
      selectStrategy({ hasInterests: true, hasHistory: true, requested: "upcoming" })
        .name,
    ).toBe("upcoming");
  });
});

function makeEventResponse(overrides: Partial<EventResponse> = {}): EventResponse {
  return {
    id: "event-1",
    title: "Концерт",
    description: "Жива музика",
    date: new Date("2028-06-01T18:00:00Z").toISOString(),
    location: "Київ",
    totalTickets: 100,
    availableTickets: 60,
    price: 50,
    imageUrl: null,
    status: "PUBLISHED",
    suspendReason: null,
    organizerId: null,
    category: { id: "cat-music", name: "Музика", slug: "music" },
    createdBy: { id: "admin-1", name: "Admin" },
    createdAt: new Date("2026-01-01T00:00:00Z").toISOString(),
    soldTickets: 40,
    occupancy: 0.4,
    ...overrides,
  };
}

class StubInterests implements InterestRepository {
  constructor(
    public ids: string[] = [],
    public keywords: string | null = null,
  ) {}

  async listInterests(): Promise<string[]> {
    return this.ids;
  }

  async setInterests(_userId: string, categoryIds: string[]): Promise<string[]> {
    this.ids = [...categoryIds];
    return this.ids;
  }

  async getKeywords(): Promise<string | null> {
    return this.keywords;
  }

  async setKeywords(_userId: string, keywords: string | null): Promise<void> {
    this.keywords = keywords;
  }
}

function stubService(args: {
  interests?: string[];
  keywords?: string | null;
  history?: Array<{
    eventId: string;
    categoryId: string;
    title: string;
    description: string;
  }>;
  eligible?: EventResponse[];
  categories?: Array<{ id: string; isActive: boolean }>;
}): { service: RecommendationService; interests: StubInterests } {
  const interests = new StubInterests(args.interests ?? [], args.keywords ?? null);
  const categories = {
    async findById(id: string) {
      const found = (args.categories ?? []).find((entry) => entry.id === id);
      if (!found) return null;
      return {
        id,
        name: "Category",
        slug: "category",
        isActive: found.isActive,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
  } as unknown as CategoryRepository;
  const events = {
    async listEligible() {
      return args.eligible ?? [];
    },
  } as unknown as EventRepository;
  const bookings = {
    async findConfirmedByUser() {
      return args.history ?? [];
    },
  } as unknown as BookingRepository;
  return {
    service: new RecommendationService(interests, categories, events, bookings),
    interests,
  };
}

describe("RecommendationService", () => {
  it("cold-start returns the popularity strategy with reasons attached", async () => {
    const { service } = stubService({
      eligible: [
        makeEventResponse({ id: "e1", soldTickets: 5 }),
        makeEventResponse({ id: "e2", soldTickets: 15 }),
      ],
    });
    const result = await service.getRecommendations("user-1");
    expect(result.strategy).toBe("popularity");
    expect(result.data).toHaveLength(2);
    expect(result.data[0]?.event.id).toBe("e2");
    for (const item of result.data) {
      expect(item.reasons.length).toBeGreaterThanOrEqual(1);
      expect(item.reasons.length).toBeLessThanOrEqual(3);
      expect(item.components).toMatchObject({
        interestCategoryMatch: expect.any(Number),
        historyAffinity: expect.any(Number),
        textSimilarity: expect.any(Number),
        popularity: expect.any(Number),
        dateProximity: expect.any(Number),
        capacityRatio: expect.any(Number),
      });
    }
  });

  it("excludes events the user already booked", async () => {
    const { service } = stubService({
      history: [
        {
          eventId: "e1",
          categoryId: "cat-music",
          title: "Концерт",
          description: "Музика",
        },
      ],
      eligible: [makeEventResponse({ id: "e1" }), makeEventResponse({ id: "e2" })],
    });
    const result = await service.getRecommendations("user-1");
    expect(result.data.map((item) => item.event.id)).toEqual(["e2"]);
  });

  it("defaults to limit 6 and caps at 20", async () => {
    const eligible = Array.from({ length: 25 }, (_, index) =>
      makeEventResponse({ id: `e${index}` }),
    );
    const { service } = stubService({ eligible });
    expect((await service.getRecommendations("user-1")).data).toHaveLength(6);
    expect((await service.getRecommendations("user-1", 20)).data).toHaveLength(20);
    await expect(service.getRecommendations("user-1", 0)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.getRecommendations("user-1", 21)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects unknown category ids with CATEGORY_INVALID", async () => {
    const { service } = stubService({ categories: [{ id: "cat-ok", isActive: true }] });
    await expect(service.setInterests("user-1", ["nope"])).rejects.toMatchObject({
      statusCode: 404,
      code: "CATEGORY_INVALID",
    });
  });

  it("rejects inactive categories with CATEGORY_INVALID", async () => {
    const { service } = stubService({ categories: [{ id: "cat-off", isActive: false }] });
    await expect(service.setInterests("user-1", ["cat-off"])).rejects.toMatchObject({
      statusCode: 400,
      code: "CATEGORY_INVALID",
    });
  });

  it("caps preference keywords at 500 chars", async () => {
    const { service } = stubService({});
    await expect(service.setPreferences("user-1", "x".repeat(501))).rejects.toMatchObject(
      { statusCode: 400 },
    );
    await expect(service.setPreferences("user-1", "  джаз  ")).resolves.toEqual({
      keywords: "джаз",
    });
  });
});
