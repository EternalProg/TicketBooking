import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../../modules/admin/admin.service.js";
import type {
  AdminStats,
  ReportRepository,
} from "../../repositories/report.repository.js";

class FakeReportRepository implements ReportRepository {
  getStatsCalls = 0;
  statsResult: AdminStats = {
    totalUsers: 0,
    totalEvents: 0,
    totalBookings: 0,
    confirmedBookings: 0,
    cancelledBookings: 0,
    totalRevenue: 0,
  };

  async getStats(): Promise<AdminStats> {
    this.getStatsCalls += 1;
    return this.statsResult;
  }
}

describe("AdminService", () => {
  let service: AdminService;
  let reports: FakeReportRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    reports = new FakeReportRepository();
    service = new AdminService(reports);
  });

  describe("getStats", () => {
    it("should return aggregated stats", async () => {
      reports.statsResult = {
        totalUsers: 10,
        totalEvents: 5,
        totalBookings: 20,
        confirmedBookings: 15,
        cancelledBookings: 5,
        totalRevenue: 500,
      };

      const result = await service.getStats();

      expect(result).toEqual({
        totalUsers: 10,
        totalEvents: 5,
        totalBookings: 20,
        confirmedBookings: 15,
        cancelledBookings: 5,
        totalRevenue: 500,
      });
      expect(reports.getStatsCalls).toBe(1);
    });

    it("should handle zero counts and null revenue", async () => {
      reports.statsResult = {
        totalUsers: 0,
        totalEvents: 0,
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        totalRevenue: 0,
      };

      const result = await service.getStats();

      expect(result).toEqual({
        totalUsers: 0,
        totalEvents: 0,
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        totalRevenue: 0,
      });
    });
  });
});
