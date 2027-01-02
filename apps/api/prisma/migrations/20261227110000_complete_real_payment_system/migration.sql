-- Extend enums without removing existing values.
ALTER TYPE "MembershipStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('PROCESSING', 'PROCESSED', 'FAILED');

-- AlterTable
ALTER TABLE "Payment"
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN "providerOrderId" TEXT,
ADD COLUMN "providerStatus" TEXT,
ADD COLUMN "providerMetadata" JSONB,
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "createdBy" TEXT,
ADD COLUMN "verificationMethod" TEXT,
ADD COLUMN "rejectedAt" TIMESTAMP(3),
ADD COLUMN "rejectedBy" TEXT,
ADD COLUMN "rejectionReason" TEXT,
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledBy" TEXT,
ADD COLUMN "failureReason" TEXT;

-- AlterTable
ALTER TABLE "PaymentSettings"
ADD COLUMN "providerVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "providerVerifiedAt" TIMESTAMP(3),
ADD COLUMN "providerCredentialRef" TEXT;

-- CreateTable
CREATE TABLE "NotificationEvent" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'WHATSAPP',
    "template" TEXT NOT NULL DEFAULT 'PAYMENT_RECEIPT',
    "recipient" TEXT,
    "payload" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAudit" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "gymId" TEXT,
    "paymentId" TEXT,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'PROCESSING',
    "payloadHash" TEXT,
    "errorMessage" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerAccountId_providerOrderId_key" ON "Payment"("provider", "providerAccountId", "providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_gymId_idempotencyKey_key" ON "Payment"("gymId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_gymId_transactionId_key" ON "Payment"("gymId", "transactionId");

-- CreateIndex
CREATE INDEX "Payment_gymId_status_idx" ON "Payment"("gymId", "status");

-- CreateIndex
CREATE INDEX "Payment_gymId_membershipId_idx" ON "Payment"("gymId", "membershipId");

-- CreateIndex
CREATE INDEX "Payment_gymId_createdAt_idx" ON "Payment"("gymId", "createdAt");

-- CreateIndex
CREATE INDEX "Receipt_gymId_issuedAt_idx" ON "Receipt"("gymId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationEvent_paymentId_channel_template_key" ON "NotificationEvent"("paymentId", "channel", "template");

-- CreateIndex
CREATE INDEX "NotificationEvent_gymId_status_nextAttemptAt_idx" ON "NotificationEvent"("gymId", "status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "NotificationEvent_paymentId_idx" ON "NotificationEvent"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentAudit_gymId_paymentId_createdAt_idx" ON "PaymentAudit"("gymId", "paymentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE INDEX "WebhookEvent_gymId_receivedAt_idx" ON "WebhookEvent"("gymId", "receivedAt");

-- AddForeignKey
ALTER TABLE "NotificationEvent" ADD CONSTRAINT "NotificationEvent_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationEvent" ADD CONSTRAINT "NotificationEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAudit" ADD CONSTRAINT "PaymentAudit_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAudit" ADD CONSTRAINT "PaymentAudit_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
