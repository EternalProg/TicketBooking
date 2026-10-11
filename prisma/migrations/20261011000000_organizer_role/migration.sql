-- ============================================================================
-- Migration: organizer role (Role.ORGANIZER) + event moderation
--            (EventStatus.SUSPENDED, Event.organizerId, Event.suspendReason)
--            + OrganizerRequest application directory
-- ============================================================================
-- Schema-change statements below were produced by:
--   prisma migrate diff --from-schema <20260927 state> --to-schema ./prisma/schema.prisma --script
-- (Pure datamodel-to-datamodel diff. The canonical
--  `--from-migrations ... --to-schema-datamodel ...` form could not be used here:
--  `--to-schema-datamodel` was removed in Prisma 7 (use `--to-schema`), and
--  `--from-migrations` requires a live shadow MySQL database, which is not
--  available in this environment. The datamodel diff is the exact incremental
--  schema change between the two states.)
--
-- Safety notes:
--   1. `Role` and `Event.status` are widened with MODIFY COLUMN, preserving
--      every existing row value. No backfill is required: existing events keep
--      `organizerId = NULL` (platform/admin events) and `suspendReason = NULL`.
--   2. MySQL 8.4 does NOT support partial/filtered unique indexes, so the
--      "one PENDING request per user" rule is NOT enforced by a unique index.
--      It is enforced application-side inside a transaction: the create path
--      re-checks for a PENDING row for the same user within the same
--      interactive transaction before inserting
--      (see OrganizerService.submit). History rows (APPROVED/REJECTED) are kept.
--      Accepted limitation: two truly concurrent submits may both pass the
--      in-transaction check (no DB constraint can express the rule);
--      sequential double-submits always fail with 409.
--   3. `Event.organizerId` uses ON DELETE SET NULL so deleting a user never
--      cascades into event loss; demoted organizers keep history as suspended
--      platform-visible rows owned by nobody.
-- Never edit prisma/migrations/20250101000000_init/migration.sql or
-- prisma/migrations/20260927000000_event_lifecycle_categories/migration.sql.
-- ============================================================================

-- AlterEnum (User.role: add ORGANIZER; existing USER/ADMIN rows untouched)
ALTER TABLE `User` MODIFY COLUMN `role` ENUM('USER', 'ADMIN', 'ORGANIZER') NOT NULL DEFAULT 'USER';

-- AlterEnum (Event.status: add SUSPENDED; existing rows keep their status)
ALTER TABLE `Event` MODIFY COLUMN `status` ENUM('DRAFT', 'PUBLISHED', 'CANCELLED', 'SUSPENDED') NOT NULL DEFAULT 'DRAFT';

-- AlterTable (Event: add organizer ownership + suspend reason; both NULLABLE,
-- so the statement succeeds on non-empty tables with no backfill)
ALTER TABLE `Event` ADD COLUMN `organizerId` VARCHAR(191) NULL,
    ADD COLUMN `suspendReason` VARCHAR(500) NULL;

-- CreateTable (OrganizerRequest; application directory with decision history)
CREATE TABLE `OrganizerRequest` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `message` VARCHAR(500) NULL,
    `reason` VARCHAR(500) NULL,
    `reviewedBy` VARCHAR(191) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decidedAt` DATETIME(3) NULL,

    INDEX `OrganizerRequest_userId_idx`(`userId`),
    INDEX `OrganizerRequest_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex (Event.organizerId for ownership checks and demote suspend)
CREATE INDEX `Event_organizerId_idx` ON `Event`(`organizerId`);

-- AddForeignKey (Event.organizerId -> User, SET NULL on user delete)
ALTER TABLE `Event` ADD CONSTRAINT `Event_organizerId_fkey` FOREIGN KEY (`organizerId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (OrganizerRequest.userId -> User, history removed with user)
ALTER TABLE `OrganizerRequest` ADD CONSTRAINT `OrganizerRequest_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey (OrganizerRequest.reviewedBy -> User, review attribution kept nullable)
ALTER TABLE `OrganizerRequest` ADD CONSTRAINT `OrganizerRequest_reviewedBy_fkey` FOREIGN KEY (`reviewedBy`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
