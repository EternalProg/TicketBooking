import { prisma } from "../../lib/prisma.js";
import type { CategoriesServiceContract } from "../../types/contracts.js";
import { invalidateEventCache } from "../../lib/redis.js";

export class CategoriesService implements CategoriesServiceContract {
  async list(isAdmin = false) {
    const categories = await prisma.category.findMany({
      where: isAdmin ? {} : { isActive: true },
      orderBy: { name: "asc" },
    });
    return categories.map(serializeCategory);
  }

  async create(data: { name: string; slug: string }) {
    try {
      const category = await prisma.category.create({
        data: { name: data.name, slug: data.slug },
      });
      await invalidateEventCache();
      return serializeCategory(category);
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
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) return null;

    try {
      const updated = await prisma.category.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
      });
      await invalidateEventCache();
      return serializeCategory(updated);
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
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) return false;

    const [eventCount, interestCount] = await Promise.all([
      prisma.event.count({ where: { categoryId: id } }),
      prisma.userInterest.count({ where: { categoryId: id } }),
    ]);

    if (eventCount > 0 || interestCount > 0) {
      throw new CategoryError(
        "Неможливо видалити категорію, оскільки вона використовується подіями або вподобаннями користувачів. Деактивуйте її замість видалення",
        409,
        "CATEGORY_IN_USE",
      );
    }

    await prisma.category.delete({ where: { id } });
    await invalidateEventCache();
    return true;
  }
}

export class CategoryError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string,
  ) {
    super(message);
    this.name = "CategoryError";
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

function serializeCategory(category: {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    isActive: category.isActive,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}
