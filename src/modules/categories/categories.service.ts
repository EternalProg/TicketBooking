import type { CategoriesServiceContract } from "../../types/contracts.js";
import type { CategoryRepository } from "../../repositories/category.repository.js";
import type { EventNotifier } from "../../observers/booking.observer.js";
import { BookingObserver } from "../../observers/booking.observer.js";
import { CategoryError } from "../../domain/errors.js";

export class CategoriesService implements CategoriesServiceContract {
  constructor(
    private categories: CategoryRepository,
    private observer: EventNotifier = new BookingObserver(),
  ) {}

  async list(isAdmin = false) {
    return this.categories.list(isAdmin);
  }

  async create(data: { name: string; slug: string }) {
    try {
      const category = await this.categories.create({ name: data.name, slug: data.slug });
      await this.observer.notify({ type: "category.mutated" });
      return category;
    } catch (err) {
      if (isUniqueConflict(err)) {
        throw new CategoryError(
          "Категорія з такою назвою або slug вже існує",
          409,
          "CATEGORY_DUPLICATE",
        );
      }
      throw err;
    }
  }

  async update(id: string, data: { name?: string; isActive?: boolean }) {
    const existing = await this.categories.findById(id);
    if (!existing) return null;

    try {
      const updated = await this.categories.update(id, {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      });
      await this.observer.notify({ type: "category.mutated" });
      return updated;
    } catch (err) {
      if (isUniqueConflict(err)) {
        throw new CategoryError(
          "Категорія з такою назвою вже існує",
          409,
          "CATEGORY_DUPLICATE",
        );
      }
      throw err;
    }
  }

  async delete(id: string) {
    const existing = await this.categories.findById(id);
    if (!existing) return false;

    const [eventCount, interestCount] = await Promise.all([
      this.categories.countEvents(id),
      this.categories.countInterests(id),
    ]);

    if (eventCount > 0 || interestCount > 0) {
      throw new CategoryError(
        "Неможливо видалити категорію, оскільки вона використовується подіями або вподобаннями користувачів. Деактивуйте її замість видалення",
        409,
        "CATEGORY_IN_USE",
      );
    }

    await this.categories.delete(id);
    await this.observer.notify({ type: "category.mutated" });
    return true;
  }
}

function isUniqueConflict(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
}
