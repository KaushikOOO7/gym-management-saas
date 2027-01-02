-- Allow non-payment notifications and serialize concurrent job delivery.
ALTER TABLE "NotificationEvent"
    ALTER COLUMN "paymentId" DROP NOT NULL,
    ADD COLUMN "eventKey" TEXT,
    ADD COLUMN "leaseUntil" TIMESTAMP(3);
CREATE UNIQUE INDEX "NotificationEvent_eventKey_key" ON "NotificationEvent"("eventKey");
CREATE UNIQUE INDEX "PaymentSettings_providerCredentialRef_key" ON "PaymentSettings"("providerCredentialRef");
CREATE UNIQUE INDEX "PaymentSettings_providerAccountId_key" ON "PaymentSettings"("providerAccountId");
