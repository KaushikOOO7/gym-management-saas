/*
  Warnings:

  - A unique constraint covering the columns `[provider,providerAccountId,providerPaymentId]` on the table `Payment` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[provider,providerAccountId,providerPaymentLinkId]` on the table `Payment` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `updatedAt` to the `Payment` table without a default value. This is not possible if the table is not empty.

*/-- AlterTable
ALTER TABLE "Payment"
ADD COLUMN "paymentLinkUrl" TEXT,
ADD COLUMN "provider" TEXT,
ADD COLUMN "providerAccountId" TEXT,
ADD COLUMN "providerPaymentId" TEXT,
ADD COLUMN "providerPaymentLinkId" TEXT,
ADD COLUMN "updatedAt" TIMESTAMP(3),
ADD COLUMN "verifiedAt" TIMESTAMP(3),
ADD COLUMN "verifiedBy" TEXT;

-- Backfill existing payments without deleting data
UPDATE "Payment"
SET "updatedAt" = CURRENT_TIMESTAMP
WHERE "updatedAt" IS NULL;

-- Enforce the required field after backfilling
ALTER TABLE "Payment"
ALTER COLUMN "updatedAt" SET NOT NULL;

-- CreateTable
CREATE TABLE "PaymentSettings" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "businessName" TEXT,
    "upiId" TEXT,
    "qrImageUrl" TEXT,
    "provider" TEXT,
    "providerAccountId" TEXT,
    "cashEnabled" BOOLEAN NOT NULL DEFAULT true,
    "upiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "onlineEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettings_gymId_key" ON "PaymentSettings"("gymId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_paymentId_key" ON "Receipt"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_receiptNumber_key" ON "Receipt"("receiptNumber");

-- CreateIndex
CREATE INDEX "Receipt_gymId_idx" ON "Receipt"("gymId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerAccountId_providerPaymentId_key" ON "Payment"("provider", "providerAccountId", "providerPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerAccountId_providerPaymentLinkId_key" ON "Payment"("provider", "providerAccountId", "providerPaymentLinkId");

-- AddForeignKey
ALTER TABLE "PaymentSettings" ADD CONSTRAINT "PaymentSettings_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
