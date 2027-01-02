-- CreateTable
CREATE TABLE `FamilyLink` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `parentId` VARCHAR(191) NOT NULL,
    `studentId` VARCHAR(191) NOT NULL,
    `issuerId` VARCHAR(191) NOT NULL,
    `state` VARCHAR(16) NOT NULL,
    `tokenHash` CHAR(64) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `FamilyLink_tokenHash_key`(`tokenHash`),
    INDEX `FamilyLink_parentId_state_studentId_idx`(`parentId`, `state`, `studentId`),
    UNIQUE INDEX `FamilyLink_classId_parentId_studentId_key`(`classId`, `parentId`, `studentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `LearningEvent` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `sourceKey` CHAR(64) NOT NULL,
    `version` INTEGER NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `content` JSON NOT NULL,
    `state` VARCHAR(16) NOT NULL,
    `previousId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `LearningEvent_classId_state_createdAt_id_idx`(`classId`, `state`, `createdAt`, `id`),
    UNIQUE INDEX `LearningEvent_classId_sourceKey_version_key`(`classId`, `sourceKey`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `LearningRecipient` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `studentId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `progress` JSON NOT NULL,
    `readAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `LearningRecipient_studentId_eventId_idx`(`studentId`, `eventId`),
    UNIQUE INDEX `LearningRecipient_eventId_studentId_key`(`eventId`, `studentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `FamilyLink` ADD CONSTRAINT `FamilyLink_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `LearningEvent` ADD CONSTRAINT `LearningEvent_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `LearningRecipient` ADD CONSTRAINT `LearningRecipient_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `LearningEvent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

