CREATE TABLE `School` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `adminId` VARCHAR(191) NOT NULL,
  `inviteHash` VARCHAR(191) NULL,
  `expiresAt` DATETIME(3) NULL,
  UNIQUE INDEX `School_adminId_key` (`adminId`),
  UNIQUE INDEX `School_inviteHash_key` (`inviteHash`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
