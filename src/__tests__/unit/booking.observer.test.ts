import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRedis = vi.hoisted(() => ({
  invalidateEventCache: vi.fn(),
  invalidateRecommendations: vi.fn(),
}));

vi.mock("../../lib/redis.js", () => mockRedis);

const mockLogger = vi.hoisted(() => ({
  warn: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock("../../lib/logger.js", () => ({ logger: mockLogger }));

import {
  BookingObserver,
  createEventCacheSubscriber,
  createRecommendationCacheSubscriber,
} from "../../observers/booking.observer.js";

describe("BookingObserver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should notify all subscribers in order", async () => {
    const observer = new BookingObserver();
    const seen: string[] = [];
    observer.subscribe((event) => {
      seen.push(`first:${event.type}`);
    });
    observer.subscribe(async (event) => {
      seen.push(`second:${event.type}`);
    });

    await observer.notify({
      type: "booking.created",
      eventId: "event-1",
      userId: "user-1",
    });

    expect(seen).toEqual(["first:booking.created", "second:booking.created"]);
  });

  it("should support unsubscribe", async () => {
    const observer = new BookingObserver();
    const seen: string[] = [];
    const unsubscribe = observer.subscribe(() => {
      seen.push("called");
    });
    unsubscribe();

    await observer.notify({ type: "category.mutated" });

    expect(seen).toHaveLength(0);
  });

  it("should do nothing when there are no subscribers", async () => {
    const observer = new BookingObserver();
    await expect(
      observer.notify({ type: "event.mutated", eventId: "event-1" }),
    ).resolves.toBeUndefined();
  });
});

describe("createEventCacheSubscriber", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should invalidate the event detail and list caches after booking", async () => {
    const subscriber = createEventCacheSubscriber();

    await subscriber({ type: "booking.created", eventId: "event-1", userId: "user-1" });
    expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith("event-1");

    await subscriber({ type: "booking.cancelled", eventId: "event-2", userId: "user-2" });
    expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith("event-2");
  });

  it("should invalidate the specific event after event mutation", async () => {
    const subscriber = createEventCacheSubscriber();

    await subscriber({ type: "event.mutated", eventId: "event-1" });
    expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith("event-1");
  });

  it("should invalidate all list caches after event creation or category mutation", async () => {
    const subscriber = createEventCacheSubscriber();

    await subscriber({ type: "event.mutated" });
    expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith(undefined);

    await subscriber({ type: "category.mutated" });
    expect(mockRedis.invalidateEventCache).toHaveBeenCalledWith();
  });

  it("should warn-log Redis faults instead of failing committed writes", async () => {
    mockRedis.invalidateEventCache.mockRejectedValueOnce(new Error("redis down"));
    const subscriber = createEventCacheSubscriber();

    await expect(
      subscriber({ type: "booking.created", eventId: "event-1", userId: "user-1" }),
    ).resolves.toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalled();
  });
});

describe("createRecommendationCacheSubscriber", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should invalidate the user's recommendation cache on booking events", async () => {
    const subscriber = createRecommendationCacheSubscriber();

    await subscriber({ type: "booking.created", eventId: "event-1", userId: "user-1" });
    expect(mockRedis.invalidateRecommendations).toHaveBeenCalledWith("user-1");

    await subscriber({ type: "booking.cancelled", eventId: "event-2", userId: "user-2" });
    expect(mockRedis.invalidateRecommendations).toHaveBeenCalledWith("user-2");
  });

  it("should ignore non-booking events", async () => {
    const subscriber = createRecommendationCacheSubscriber();

    await subscriber({ type: "category.mutated" });
    expect(mockRedis.invalidateRecommendations).not.toHaveBeenCalled();
  });
});
