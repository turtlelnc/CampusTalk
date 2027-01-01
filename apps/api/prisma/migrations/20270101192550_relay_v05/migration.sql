-- CreateTable
CREATE TABLE `ClassRoom` (
    `id` VARCHAR(191) NOT NULL,
    `schoolId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `grade` VARCHAR(191) NULL,
    `timezone` VARCHAR(191) NOT NULL DEFAULT 'Asia/Shanghai',
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ClassRoom_schoolId_idx`(`schoolId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ClassMember` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `role` VARCHAR(24) NOT NULL,
    `label` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `untilAt` DATETIME(3) NULL,

    INDEX `ClassMember_userId_idx`(`userId`),
    UNIQUE INDEX `ClassMember_classId_userId_key`(`classId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RelayTask` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `schoolId` VARCHAR(191) NOT NULL,
    `template` VARCHAR(32) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `payload` JSON NOT NULL,
    `recurrence` JSON NULL,
    `dueAt` DATETIME(3) NULL,
    `assigneeId` VARCHAR(191) NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `RelayTask_classId_status_idx`(`classId`, `status`),
    INDEX `RelayTask_classId_dueAt_idx`(`classId`, `dueAt`),
    INDEX `RelayTask_schoolId_idx`(`schoolId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RelayEvent` (
    `taskId` VARCHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `timestamp` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `payload` JSON NOT NULL,

    PRIMARY KEY (`taskId`, `seq`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WorkflowRule` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `template` VARCHAR(32) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `title` VARCHAR(191) NOT NULL,
    `body` JSON NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WorkflowRule_classId_template_idx`(`classId`, `template`),
    UNIQUE INDEX `WorkflowRule_classId_template_version_key`(`classId`, `template`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ImprovementProposal` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `schoolId` VARCHAR(191) NOT NULL,
    `template` VARCHAR(32) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `originalVersion` INTEGER NOT NULL DEFAULT 0,
    `candidate` JSON NOT NULL,
    `diff` JSON NOT NULL,
    `expectedBenefit` JSON NULL,
    `risk` JSON NULL,
    `evidenceRequirements` JSON NULL,
    `rollback` JSON NULL,
    `status` VARCHAR(24) NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ImprovementProposal_classId_status_idx`(`classId`, `status`),
    INDEX `ImprovementProposal_schoolId_idx`(`schoolId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TrialRun` (
    `id` VARCHAR(191) NOT NULL,
    `proposalId` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `groupLabel` VARCHAR(191) NOT NULL,
    `memberIds` JSON NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `evidence` JSON NOT NULL,
    `independent` JSON NOT NULL,
    `startedAt` DATETIME(3) NULL,
    `endedAt` DATETIME(3) NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,

    INDEX `TrialRun_proposalId_version_idx`(`proposalId`, `version`),
    INDEX `TrialRun_classId_idx`(`classId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PointLedger` (
    `id` VARCHAR(191) NOT NULL,
    `schoolId` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NOT NULL,
    `recipientType` VARCHAR(12) NOT NULL,
    `recipientId` VARCHAR(191) NOT NULL,
    `taskId` VARCHAR(191) NULL,
    `ruleVersion` VARCHAR(191) NULL,
    `proposalId` VARCHAR(191) NULL,
    `trialId` VARCHAR(191) NULL,
    `eventRef` VARCHAR(191) NULL,
    `points` INTEGER NOT NULL,
    `kind` VARCHAR(24) NOT NULL,
    `reason` TEXT NOT NULL,
    `evidence` JSON NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `businessKey` VARCHAR(191) NOT NULL,
    `operatorId` VARCHAR(191) NOT NULL,
    `reviewerId` VARCHAR(191) NULL,
    `reversingOf` VARCHAR(191) NULL,
    `reversedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PointLedger_businessKey_key`(`businessKey`),
    INDEX `PointLedger_classId_recipientType_recipientId_idx`(`classId`, `recipientType`, `recipientId`),
    INDEX `PointLedger_schoolId_createdAt_idx`(`schoolId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PointAppeal` (
    `id` VARCHAR(191) NOT NULL,
    `ledgerId` VARCHAR(191) NOT NULL,
    `claimantId` VARCHAR(191) NOT NULL,
    `reason` TEXT NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `decision` VARCHAR(24) NULL,
    `decidedBy` VARCHAR(191) NULL,
    `decidedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PointAppeal_ledgerId_key`(`ledgerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CounterExample` (
    `id` VARCHAR(191) NOT NULL,
    `classId` VARCHAR(191) NULL,
    `template` VARCHAR(32) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `title` VARCHAR(191) NOT NULL,
    `spec` JSON NOT NULL,
    `expected` VARCHAR(24) NOT NULL,
    `source` VARCHAR(24) NOT NULL,
    `confirmedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CounterExample_template_idx`(`template`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ClassMember` ADD CONSTRAINT `ClassMember_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClassMember` ADD CONSTRAINT `ClassMember_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RelayTask` ADD CONSTRAINT `RelayTask_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RelayEvent` ADD CONSTRAINT `RelayEvent_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `RelayTask`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkflowRule` ADD CONSTRAINT `WorkflowRule_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ImprovementProposal` ADD CONSTRAINT `ImprovementProposal_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrialRun` ADD CONSTRAINT `TrialRun_proposalId_fkey` FOREIGN KEY (`proposalId`) REFERENCES `ImprovementProposal`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PointLedger` ADD CONSTRAINT `PointLedger_classId_fkey` FOREIGN KEY (`classId`) REFERENCES `ClassRoom`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PointAppeal` ADD CONSTRAINT `PointAppeal_ledgerId_fkey` FOREIGN KEY (`ledgerId`) REFERENCES `PointLedger`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
