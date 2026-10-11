import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import bcrypt from "bcryptjs";
import { CATEGORY_SEED_DATA } from "../src/modules/categories/category-data.js";

function buildAdapter(): PrismaMariaDb {
  const url = new URL(
    process.env["DATABASE_URL"] ?? "mysql://root:root@localhost:3306/ticket_booking",
  );

  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port) || 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    connectionLimit: 5,
  });
}

const prisma = new PrismaClient({ adapter: buildAdapter() });

async function main() {
  console.log("Seeding database...");

  const adminEmail = process.env["ADMIN_EMAIL"] ?? "admin@ticket.local";
  const adminPassword = await bcrypt.hash(
    process.env["ADMIN_PASSWORD"] ?? "admin123",
    12,
  );
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      password: adminPassword,
      name: "Адміністратор",
      role: "ADMIN",
    },
  });

  console.log(`Created admin: ${admin.email}`);

  const userPassword = await bcrypt.hash("user123", 12);
  const user = await prisma.user.upsert({
    where: { email: "user@example.com" },
    update: {},
    create: {
      email: "user@example.com",
      password: userPassword,
      name: "Тестовий Користувач",
      role: "USER",
    },
  });

  console.log(`Created user: ${user.email}`);

  // Categories first: events reference them via categoryId. Upsert by slug so
  // re-running the seed (e.g. after the data migration, which inserts the
  // same fixed rows) never creates duplicates.
  const categoryIds = new Map<string, string>();
  for (const category of CATEGORY_SEED_DATA) {
    const row = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {},
      create: { name: category.name, slug: category.slug, isActive: true },
    });
    categoryIds.set(category.slug, row.id);
    console.log(`Ensured category: ${row.name} (${row.slug})`);
  }

  function categoryId(slug: string): string {
    const id = categoryIds.get(slug);
    if (!id) throw new Error(`Unknown category slug in seed: ${slug}`);
    return id;
  }

  const events = [
    {
      title: "Вечір джазу під відкритим небом",
      description: "Концерт джазових колективів просто неба у міському парку",
      date: new Date("2027-05-15T18:00:00Z"),
      location: "Міський парк культури",
      totalTickets: 200,
      availableTickets: 200,
      price: 150.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("music"),
      createdById: admin.id,
    },
    {
      title: "Театральна вистава: Лісова пісня",
      description: "Класична драма Лесі Українки у постановці міського театру",
      date: new Date("2027-04-20T19:30:00Z"),
      location: "Міський академічний театр",
      totalTickets: 150,
      availableTickets: 150,
      price: 80.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("theatre"),
      createdById: admin.id,
    },
    {
      title: "Виставка: Сучасні перспективи",
      description: "Експозиція робіт сучасних художників, що досліджують теми міста",
      date: new Date("2027-06-01T10:00:00Z"),
      location: "Національний художній музей",
      totalTickets: 100,
      availableTickets: 100,
      price: 50.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("art"),
      createdById: admin.id,
    },
    {
      title: "Фестиваль науки: відкриття та демонстрації",
      description: "Ключова доповідь та наукові демонстрації на відкритті фестивалю",
      date: new Date("2027-03-10T09:00:00Z"),
      location: "Міжнародний виставковий центр",
      totalTickets: 300,
      availableTickets: 300,
      price: 0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("science"),
      createdById: admin.id,
    },
    {
      title: "Міський благодійний забіг",
      description: "Благодійний забіг центральними вулицями міста для всіх охочих",
      date: new Date("2027-05-30T08:00:00Z"),
      location: "Міський стадіон",
      totalTickets: 250,
      availableTickets: 250,
      price: 100.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("sport"),
      createdById: admin.id,
    },
    {
      title: "Ніч короткого метра",
      description: "Показ добірки короткометражних фільмів українських режисерів",
      date: new Date("2027-07-12T20:00:00Z"),
      location: "Кінотеатр «Жовтень»",
      totalTickets: 180,
      availableTickets: 180,
      price: 120.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("cinema"),
      createdById: admin.id,
    },
    {
      title: "Літній фестиваль вуличної їжі та музики",
      description: "Фестиваль вуличної їжі, локальних виробників та живої музики",
      date: new Date("2027-08-21T12:00:00Z"),
      location: "Центральна площа міста",
      totalTickets: 500,
      availableTickets: 500,
      price: 60.0,
      status: "PUBLISHED" as const,
      categoryId: categoryId("festivals"),
      createdById: admin.id,
    },
    {
      title: "Конференція: Майбутнє освіти",
      description: "Чернетка програми конференції: доповіді та панельні дискусії",
      date: new Date("2027-09-18T10:00:00Z"),
      location: "Конгрес-центр",
      totalTickets: 220,
      availableTickets: 220,
      price: 200.0,
      status: "DRAFT" as const,
      categoryId: categoryId("conferences"),
      createdById: admin.id,
    },
    {
      title: "Кінопоказ: Ретроспектива (скасовано)",
      description: "Показ скасовано організатором; приклад скасованої події",
      date: new Date("2027-10-02T19:00:00Z"),
      location: "Кінотеатр «Жовтень»",
      totalTickets: 120,
      availableTickets: 120,
      price: 90.0,
      status: "CANCELLED" as const,
      categoryId: categoryId("cinema"),
      createdById: admin.id,
    },
  ];

  // Base events are guarded by title (like the Phase-13 owned event below),
  // so re-running the seed never duplicates them.
  for (const eventData of events) {
    const existing = await prisma.event.findFirst({
      where: { title: eventData.title },
    });
    if (existing) {
      console.log(`Skipped event (already seeded): ${eventData.title}`);
      continue;
    }
    const event = await prisma.event.create({ data: eventData });
    console.log(`Created event: ${event.title} (₴${event.price}) [${eventData.status}]`);
  }

  // Phase 13 slice 2 demo: one ORGANIZER with an owned PUBLISHED event plus
  // one PENDING organizer application from a second user. Users are upserted
  // so re-running the seed never duplicates them; the event/request are
  // created only when absent (checked by title / pending row).
  const organizerPassword = await bcrypt.hash("organizer123", 12);
  const organizer = await prisma.user.upsert({
    where: { email: "organizer@example.com" },
    update: {},
    create: {
      email: "organizer@example.com",
      password: organizerPassword,
      name: "Тестовий Організатор",
      role: "ORGANIZER",
    },
  });

  console.log(`Created organizer: ${organizer.email}`);

  const applicantPassword = await bcrypt.hash("applicant123", 12);
  const applicant = await prisma.user.upsert({
    where: { email: "applicant@example.com" },
    update: {},
    create: {
      email: "applicant@example.com",
      password: applicantPassword,
      name: "Майбутній Організатор",
      role: "USER",
    },
  });

  console.log(`Created applicant: ${applicant.email}`);

  const ownedTitle = "Авторський вечір організатора";
  const existingOwned = await prisma.event.findFirst({ where: { title: ownedTitle } });
  if (!existingOwned) {
    const owned = await prisma.event.create({
      data: {
        title: ownedTitle,
        description:
          "Демонстраційна подія власника-організатора: жива музика та спілкування",
        date: new Date("2027-06-20T18:00:00Z"),
        location: "Студентський хаб",
        totalTickets: 80,
        availableTickets: 80,
        price: 120.0,
        status: "PUBLISHED",
        categoryId: categoryId("music"),
        createdById: organizer.id,
        organizerId: organizer.id,
      },
    });
    console.log(`Created organizer event: ${owned.title} [PUBLISHED]`);
  }

  const existingPending = await prisma.organizerRequest.findFirst({
    where: { userId: applicant.id, status: "PENDING" },
  });
  if (!existingPending) {
    const pending = await prisma.organizerRequest.create({
      data: {
        userId: applicant.id,
        status: "PENDING",
        message: "Хочу організовувати студентські концерти та лекції",
      },
    });
    console.log(`Created organizer request: ${pending.id} [PENDING]`);
  }

  console.log("Seeding complete!");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
