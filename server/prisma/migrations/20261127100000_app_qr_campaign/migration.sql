-- CreateTable
CREATE TABLE `AppQrCampaign` (
    `id` INTEGER NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `percentage` INTEGER NOT NULL DEFAULT 10,
    `attributionMinutes` INTEGER NOT NULL DEFAULT 1440,
    `minimumOrder` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `maximumDiscount` DECIMAL(10, 2) NULL,
    `allowCouponStacking` BOOLEAN NOT NULL DEFAULT false,
    `startsAt` DATETIME(3) NULL,
    `endsAt` DATETIME(3) NULL,
    `historyBackfilledAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AppQrVisit` (
    `id` VARCHAR(191) NOT NULL,
    `tokenHash` CHAR(64) NULL,
    `platform` VARCHAR(12) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NULL,
    `consumedAt` DATETIME(3) NULL,
    `outcome` VARCHAR(40) NULL,
    `verifiedAt` DATETIME(3) NULL,

    UNIQUE INDEX `AppQrVisit_tokenHash_key`(`tokenHash`),
    INDEX `AppQrVisit_outcome_idx`(`outcome`),
    INDEX `AppQrVisit_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AppQrIdentityHistory` (
    `key` CHAR(64) NOT NULL,
    `firstSeenAt` DATETIME(3) NOT NULL,
    `source` VARCHAR(32) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AppQrBenefit` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `phoneHash` CHAR(64) NOT NULL,
    `acquisitionHash` CHAR(64) NOT NULL,
    `deviceKeyHash` CHAR(64) NOT NULL,
    `visitId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` VARCHAR(191) NULL,
    `discount` DECIMAL(10, 2) NULL,
    `redeemedAt` DATETIME(3) NULL,

    UNIQUE INDEX `AppQrBenefit_customerId_key`(`customerId`),
    UNIQUE INDEX `AppQrBenefit_phoneHash_key`(`phoneHash`),
    UNIQUE INDEX `AppQrBenefit_acquisitionHash_key`(`acquisitionHash`),
    UNIQUE INDEX `AppQrBenefit_deviceKeyHash_key`(`deviceKeyHash`),
    UNIQUE INDEX `AppQrBenefit_visitId_key`(`visitId`),
    UNIQUE INDEX `AppQrBenefit_orderId_key`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AppQrChallenge` (
    `customerId` VARCHAR(191) NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `platform` VARCHAR(12) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AppQrChallenge_hash_key`(`hash`),
    PRIMARY KEY (`customerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

