-- ============================================================================
-- Migration: event lifecycle (DRAFT/PUBLISHED/CANCELLED) + Category directory
--            + UserInterest / User.preferenceKeywords + indexes
-- ============================================================================
-- Schema-change statements below were produced by:
--   prisma migrate diff --from-schema <20250101 state> --to-schema ./prisma/schema.prisma --script
-- (Pure datamodel-to-datamodel diff. The canonical
--  `--from-migrations ... --to-schema-datamodel ...` form could not be used here:
--  `--to-schema-datamodel` was removed in Prisma 7 (use `--to-schema`), and
--  `--from-migrations` requires a live shadow MySQL database, which is not
--  available in this environment. The datamodel diff is the exact incremental
--  schema change between the two states.)
--
-- Safety edits vs the raw diff output (required for the legacy-data path):
--   1. The raw `ALTER TABLE Event` drops `category` and adds
--      `categoryId NOT NULL` in one step, which would (a) destroy the legacy
--      strings before they can be mapped and (b) fail on any non-empty DB.
--      It is therefore split: `categoryId` is added NULLABLE first, the data
--      migration backfills it, then it is tightened to NOT NULL and the legacy
--      `category` column is dropped last.
--   2. Statements are reordered so every referenced table exists before use.
-- Never edit prisma/migrations/20250101000000_init/migration.sql.
-- ============================================================================

-- AlterTable (User: new preferenceKeywords column; verbatim from diff)
ALTER TABLE `User` ADD COLUMN `preferenceKeywords` VARCHAR(500) NULL;

-- CreateTable (Category; verbatim from diff)
CREATE TABLE `Category` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Category_name_key`(`name`),
    UNIQUE INDEX `Category_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable (UserInterest; verbatim from diff)
CREATE TABLE `UserInterest` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `categoryId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `UserInterest_userId_idx`(`userId`),
    UNIQUE INDEX `UserInterest_userId_categoryId_key`(`userId`, `categoryId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable (Event: add lifecycle + category FK columns; EDITED vs diff —
-- `categoryId` added NULLABLE and legacy `category` kept until the data
-- migration below has mapped every row; see header note 1)
ALTER TABLE `Event` ADD COLUMN `categoryId` VARCHAR(191) NULL,
    ADD COLUMN `status` ENUM('DRAFT', 'PUBLISHED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT';

-- ============================================================================
-- DATA MIGRATION (hand-written, clearly marked)
-- Canonical slug list mirrors `src/modules/categories/category-data.ts`
-- (CATEGORY_SEED_DATA): music/theatre/art/science/sport/cinema/conferences/
-- festivals/other with the Ukrainian names below. Slugs are immutable after
-- creation; renames change `name` only.
-- ============================================================================

-- 1. Seed the fixed category directory (idempotent on slug).
INSERT INTO `Category` (`id`, `name`, `slug`, `isActive`, `createdAt`, `updatedAt`) VALUES
    (UUID(), 'Музика', 'music', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Театр', 'theatre', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Мистецтво', 'art', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Наука', 'science', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Спорт', 'sport', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Кіно', 'cinema', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Конференції', 'conferences', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Фестивалі', 'festivals', TRUE, NOW(3), NOW(3)),
    (UUID(), 'Інше', 'other', TRUE, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `name` = `name`;

-- 2. Legacy events were publicly listed/bookable, so they stay visible as PUBLISHED.
--    (The column default above is DRAFT, which applies to newly created rows.)
UPDATE `Event` SET `status` = 'PUBLISHED' WHERE `status` = 'DRAFT';

-- 3. Map every legacy `Event.category` string to a Category row.
--    Known Ukrainian names and known English variants map to their slugs;
--    NULL and anything unknown map to `other` (Інше), so no event is left
--    without a `categoryId`.
UPDATE `Event` SET `categoryId` = CASE
    WHEN `category` IN ('Музика', 'Music') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'music')
    WHEN `category` IN ('Театр', 'Theatre', 'Theater') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'theatre')
    WHEN `category` IN ('Мистецтво', 'Art') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'art')
    WHEN `category` IN ('Наука', 'Science') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'science')
    WHEN `category` IN ('Спорт', 'Sport') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'sport')
    WHEN `category` IN ('Кіно', 'Cinema') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'cinema')
    WHEN `category` IN ('Конференції', 'Conferences', 'Conference') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'conferences')
    WHEN `category` IN ('Фестивалі', 'Festivals', 'Festival') THEN (SELECT `id` FROM `Category` WHERE `slug` = 'festivals')
    ELSE (SELECT `id` FROM `Category` WHERE `slug` = 'other')
END;

-- ============================================================================
-- END OF DATA MIGRATION — schema finalization below
-- ============================================================================

-- Tighten `categoryId` now that every row is backfilled (was NULLABLE above).
ALTER TABLE `Event` MODIFY COLUMN `categoryId` VARCHAR(191) NOT NULL;

-- Drop the legacy free-text column only after its values have been mapped.
ALTER TABLE `Event` DROP COLUMN `category`;

-- CreateIndex (verbatim from diff)
CREATE INDEX `Event_status_idx` ON `Event`(`status`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Event_date_idx` ON `Event`(`date`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Event_categoryId_idx` ON `Event`(`categoryId`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Event_status_date_idx` ON `Event`(`status`, `date`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Booking_status_idx` ON `Booking`(`status`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Booking_eventId_idx` ON `Booking`(`eventId`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Booking_userId_idx` ON `Booking`(`userId`);

-- CreateIndex (verbatim from diff)
CREATE INDEX `Booking_createdAt_idx` ON `Booking`(`createdAt`);

-- AddForeignKey (verbatim from diff)
ALTER TABLE `Event` ADD CONSTRAINT `Event_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `Category`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (verbatim from diff)
ALTER TABLE `UserInterest` ADD CONSTRAINT `UserInterest_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey (verbatim from diff)
ALTER TABLE `UserInterest` ADD CONSTRAINT `UserInterest_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `Category`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
