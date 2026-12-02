CREATE TABLE `WelcomeScreen` (
  `channel` VARCHAR(16) NOT NULL,
  `imagePath` VARCHAR(191) NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT false,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`channel`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
