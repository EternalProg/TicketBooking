import { describe, it, expect } from "vitest";
import {
  HIGH_OCCUPANCY_THRESHOLD,
  LOW_OCCUPANCY_THRESHOLD,
  bucketByMonth,
  demandBand,
  occupancy,
} from "../../domain/reporting.js";

describe("occupancy", () => {
  it("should compute the sold share", () => {
    expect(occupancy(80, 100)).toBeCloseTo(0.8);
    expect(occupancy(0, 100)).toBe(0);
    expect(occupancy(100, 100)).toBe(1);
  });

  it("should return 0 when total is 0 (no division by zero)", () => {
    expect(occupancy(0, 0)).toBe(0);
    expect(occupancy(5, 0)).toBe(0);
  });
});

describe("demandBand", () => {
  it("should expose the documented thresholds", () => {
    expect(HIGH_OCCUPANCY_THRESHOLD).toBe(0.8);
    expect(LOW_OCCUPANCY_THRESHOLD).toBe(0.3);
  });

  it("should mark >= 0.80 as HIGH", () => {
    expect(demandBand(0.8)).toBe("HIGH");
    expect(demandBand(0.95)).toBe("HIGH");
    expect(demandBand(1)).toBe("HIGH");
  });

  it("should mark 0.79 as not HIGH", () => {
    expect(demandBand(0.79)).toBe("MEDIUM");
  });

  it("should mark < 0.30 as LOW", () => {
    expect(demandBand(0.29)).toBe("LOW");
    expect(demandBand(0)).toBe("LOW");
  });

  it("should mark exactly 0.30 as not LOW", () => {
    expect(demandBand(0.3)).toBe("MEDIUM");
  });
});

describe("bucketByMonth", () => {
  it("should aggregate rows into ascending YYYY-MM buckets", () => {
    const rows = [
      { createdAt: new Date("2026-03-15T10:00:00Z"), quantity: 2, totalPrice: 100 },
      { createdAt: new Date("2026-01-05T10:00:00Z"), quantity: 1, totalPrice: 50 },
      { createdAt: new Date("2026-03-20T10:00:00Z"), quantity: 3, totalPrice: 150 },
    ];

    expect(bucketByMonth(rows)).toEqual([
      { month: "2026-01", bookings: 1, tickets: 1, revenue: 50 },
      { month: "2026-03", bookings: 2, tickets: 5, revenue: 250 },
    ]);
  });

  it("should accept ISO string dates", () => {
    const rows = [{ createdAt: "2026-02-01T00:00:00Z", quantity: 1, totalPrice: 10 }];
    expect(bucketByMonth(rows)).toEqual([
      { month: "2026-02", bookings: 1, tickets: 1, revenue: 10 },
    ]);
  });

  it("should zero-fill the last N months including the current one", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const rows = [
      { createdAt: new Date("2026-06-02T10:00:00Z"), quantity: 1, totalPrice: 20 },
    ];

    expect(bucketByMonth(rows, 3, now)).toEqual([
      { month: "2026-04", bookings: 0, tickets: 0, revenue: 0 },
      { month: "2026-05", bookings: 0, tickets: 0, revenue: 0 },
      { month: "2026-06", bookings: 1, tickets: 1, revenue: 20 },
    ]);
  });

  it("should return all-zero buckets when there are no rows", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    expect(bucketByMonth([], 2, now)).toEqual([
      { month: "2026-05", bookings: 0, tickets: 0, revenue: 0 },
      { month: "2026-06", bookings: 0, tickets: 0, revenue: 0 },
    ]);
  });

  it("should exclude out-of-window rows when months is given (no window leak)", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const rows = [
      { createdAt: new Date("2026-06-02T10:00:00Z"), quantity: 1, totalPrice: 20 },
      { createdAt: new Date("2020-01-05T10:00:00Z"), quantity: 9, totalPrice: 900 },
    ];

    const result = bucketByMonth(rows, 2, now);

    expect(result).toHaveLength(2);
    expect(result).toEqual([
      { month: "2026-05", bookings: 0, tickets: 0, revenue: 0 },
      { month: "2026-06", bookings: 1, tickets: 1, revenue: 20 },
    ]);
  });
});
