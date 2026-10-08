import { invalidateEventCache, invalidateRecommendations } from "../lib/redis.js";
import { logger } from "../lib/logger.js";

export type ObserverEvent =
  | { type: "booking.created"; eventId: string; userId: string }
  | { type: "booking.cancelled"; eventId: string; userId: string }
  | { type: "event.mutated"; eventId?: string }
  | { type: "category.mutated" };

export type ObserverListener = (event: ObserverEvent) => void | Promise<void>;

export interface EventNotifier {
  notify(event: ObserverEvent): void | Promise<void>;
}

export class BookingObserver implements EventNotifier {
  private listeners: ObserverListener[] = [];

  subscribe(listener: ObserverListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((current) => current !== listener);
    };
  }

  async notify(event: ObserverEvent): Promise<void> {
    for (const listener of this.listeners) {
      await listener(event);
    }
  }
}

export function createEventCacheSubscriber(): ObserverListener {
  return async (event) => {
    try {
      switch (event.type) {
        case "booking.created":
        case "booking.cancelled":
          await invalidateEventCache(event.eventId);
          break;
        case "event.mutated":
          await invalidateEventCache(event.eventId);
          break;
        case "category.mutated":
          await invalidateEventCache();
          break;
      }
    } catch (err) {
      logger.warn({ err, event }, "Failed to invalidate event cache after commit");
    }
  };
}

// Per-user recommendation cache goes stale whenever that user's booking
// set changes (create/cancel alters history affinity, popularity and
// the already-booked exclusion), so the subscriber invalidates it by
// the userId carried in the booking event payload.
export function createRecommendationCacheSubscriber(): ObserverListener {
  return async (event) => {
    try {
      switch (event.type) {
        case "booking.created":
        case "booking.cancelled":
          await invalidateRecommendations(event.userId);
          break;
        default:
          break;
      }
    } catch (err) {
      logger.warn(
        { err, event },
        "Failed to invalidate recommendation cache after commit",
      );
    }
  };
}
