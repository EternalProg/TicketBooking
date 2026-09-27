import type { AdminServiceContract } from "../../types/contracts.js";
import type { ReportRepository } from "../../repositories/report.repository.js";

export class AdminService implements AdminServiceContract {
  constructor(private reports: ReportRepository) {}

  async getStats() {
    return this.reports.getStats();
  }
}
