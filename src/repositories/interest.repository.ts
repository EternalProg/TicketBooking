import { prisma } from "../lib/prisma.js";

export interface InterestRepository {
  listInterests(userId: string): Promise<string[]>;
  setInterests(userId: string, categoryIds: string[]): Promise<string[]>;
  getKeywords(userId: string): Promise<string | null>;
  setKeywords(userId: string, keywords: string | null): Promise<void>;
}

export class PrismaInterestRepository implements InterestRepository {
  async listInterests(userId: string): Promise<string[]> {
    const rows = await prisma.userInterest.findMany({
      where: { userId },
      select: { categoryId: true },
      orderBy: { categoryId: "asc" },
    });
    return rows.map((row) => row.categoryId);
  }

  async setInterests(userId: string, categoryIds: string[]): Promise<string[]> {
    const unique = [...new Set(categoryIds)].sort();
    await prisma.$transaction([
      prisma.userInterest.deleteMany({ where: { userId } }),
      ...(unique.length > 0
        ? [
            prisma.userInterest.createMany({
              data: unique.map((categoryId) => ({ userId, categoryId })),
            }),
          ]
        : []),
    ]);
    return unique;
  }

  async getKeywords(userId: string): Promise<string | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { preferenceKeywords: true },
    });
    return user?.preferenceKeywords ?? null;
  }

  async setKeywords(userId: string, keywords: string | null): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { preferenceKeywords: keywords },
    });
  }
}
