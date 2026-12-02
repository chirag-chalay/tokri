CREATE TABLE `AppDownloadSetting` (
  `id` INTEGER NOT NULL,
  `googlePlayUrl` VARCHAR(2048) NULL,
  `appleAppStoreUrl` VARCHAR(2048) NULL,
  `automaticRedirect` BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
