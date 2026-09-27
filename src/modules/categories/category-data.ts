// Canonical category directory: single source of truth for the fixed
// Ukrainian-name -> ASCII-slug mapping shared by the seed (`prisma/seed.ts`)
// and the data migration in
// `prisma/migrations/20260927000000_event_lifecycle_categories/migration.sql`
// (SQL cannot import TypeScript, so the migration mirrors these literals;
// keep them in sync). Slugs are immutable after creation — renames change
// `name` only.

export interface CategorySeedEntry {
  name: string;
  slug: string;
}

export const OTHER_CATEGORY_SLUG = "other";

export const CATEGORY_SEED_DATA: readonly CategorySeedEntry[] = [
  { name: "Музика", slug: "music" },
  { name: "Театр", slug: "theatre" },
  { name: "Мистецтво", slug: "art" },
  { name: "Наука", slug: "science" },
  { name: "Спорт", slug: "sport" },
  { name: "Кіно", slug: "cinema" },
  { name: "Конференції", slug: "conferences" },
  { name: "Фестивалі", slug: "festivals" },
  { name: "Інше", slug: "other" },
];

// Maps every known legacy `Event.category` free-text value (Ukrainian names
// used by past seeds plus English variants used by fixtures) to its slug.
// Unknown values and NULL resolve to `other`. Mirrors the CASE mapping in the
// migration SQL above.
export const LEGACY_CATEGORY_TO_SLUG: Readonly<Record<string, string>> = {
  Музика: "music",
  Music: "music",
  Театр: "theatre",
  Theatre: "theatre",
  Theater: "theatre",
  Мистецтво: "art",
  Art: "art",
  Наука: "science",
  Science: "science",
  Спорт: "sport",
  Sport: "sport",
  Кіно: "cinema",
  Cinema: "cinema",
  Конференції: "conferences",
  Conferences: "conferences",
  Conference: "conferences",
  Фестивалі: "festivals",
  Festivals: "festivals",
  Festival: "festivals",
  Інше: "other",
  Other: "other",
};

export function resolveLegacyCategorySlug(value: string | null | undefined): string {
  if (value) {
    const slug = LEGACY_CATEGORY_TO_SLUG[value];
    if (slug) return slug;
  }
  return OTHER_CATEGORY_SLUG;
}
