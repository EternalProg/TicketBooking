import { prisma } from "../lib/prisma.js";
import type { Category as CategoryRecord } from "../generated/prisma/client.js";
import type { CategoryResponse } from "../types/responses.js";

export type { CategoryRecord };

export interface CategoryRepository {
  list(isAdmin?: boolean): Promise<CategoryResponse[]>;
  findById(id: string): Promise<CategoryRecord | null>;
  findByIdOrSlug(raw: string): Promise<{ id: string; isActive: boolean } | null>;
  create(data: { name: string; slug: string }): Promise<CategoryResponse>;
  update(
    id: string,
    data: { name?: string; isActive?: boolean },
  ): Promise<CategoryResponse>;
  delete(id: string): Promise<void>;
  countEvents(categoryId: string): Promise<number>;
  countInterests(categoryId: string): Promise<number>;
}

export class PrismaCategoryRepository implements CategoryRepository {
  async list(isAdmin = false) {
    const categories = await prisma.category.findMany({
      where: isAdmin ? {} : { isActive: true },
      orderBy: { name: "asc" },
    });
    return categories.map(serializeCategory);
  }

  async findById(id: string) {
    return prisma.category.findUnique({ where: { id } });
  }

  async findByIdOrSlug(raw: string) {
    return prisma.category.findFirst({
      where: { OR: [{ id: raw }, { slug: raw }] },
      select: { id: true, isActive: true },
    });
  }

  async create(data: { name: string; slug: string }) {
    const category = await prisma.category.create({
      data: { name: data.name, slug: data.slug },
    });
    return serializeCategory(category);
  }

  async update(id: string, data: { name?: string; isActive?: boolean }) {
    const updated = await prisma.category.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
    return serializeCategory(updated);
  }

  async delete(id: string): Promise<void> {
    await prisma.category.delete({ where: { id } });
  }

  async countEvents(categoryId: string): Promise<number> {
    return prisma.event.count({ where: { categoryId } });
  }

  async countInterests(categoryId: string): Promise<number> {
    return prisma.userInterest.count({ where: { categoryId } });
  }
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
