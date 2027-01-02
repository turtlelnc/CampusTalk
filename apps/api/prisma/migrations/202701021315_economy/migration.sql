-- CreateTable
CREATE TABLE `EconomyRecord` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `schoolId` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `proposalId` VARCHAR(191) NULL,
    `stream` VARCHAR(120) NOT NULL,
    `revision` INTEGER NOT NULL,
    `snapshot` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EconomyRecord_classId_proposalId_revision_idx`(`classId`, `proposalId`, `revision`),
    INDEX `EconomyRecord_classId_createdAt_idx`(`classId`, `createdAt`),
    UNIQUE INDEX `EconomyRecord_classId_stream_revision_key`(`classId`, `stream`, `revision`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EconomyRecord` ADD CONSTRAINT `EconomyRecord_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EconomyRecord` ADD CONSTRAINT `EconomyRecord_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EconomyRecord` ADD CONSTRAINT `EconomyRecord_proposalId_fkey` FOREIGN KEY (`proposalId`) REFERENCES `ImprovementProposal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

