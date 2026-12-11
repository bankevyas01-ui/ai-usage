-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('MANUAL_TOPUP', 'AUTO_TOPUP');

-- AlterTable Customer
ALTER TABLE "Customer" ADD COLUMN "stripeCustomerId" TEXT;
CREATE UNIQUE INDEX "Customer_stripeCustomerId_key" ON "Customer"("stripeCustomerId");

-- AlterTable Wallet
ALTER TABLE "Wallet"
  ADD COLUMN "autoTopupEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "autoTopupThreshold" DECIMAL(18,8) NOT NULL DEFAULT 0,
  ADD COLUMN "autoTopupAmount" DECIMAL(18,8) NOT NULL DEFAULT 0,
  ADD COLUMN "lastAutoTopupAt" TIMESTAMP(3),
  ADD COLUMN "lowBalanceAlertSent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable AlertSettings
CREATE TABLE "AlertSettings" (
  "id" TEXT NOT NULL,
  "developerId" TEXT NOT NULL,
  "lowBalanceEmail" TEXT,
  "alertThreshold" DECIMAL(18,8) NOT NULL DEFAULT 5,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AlertSettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AlertSettings_developerId_key" ON "AlertSettings"("developerId");
ALTER TABLE "AlertSettings" ADD CONSTRAINT "AlertSettings_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "Developer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable Payment
CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "stripePaymentIntentId" TEXT,
  "stripeCheckoutSessionId" TEXT,
  "amount" DECIMAL(18,8) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "type" "PaymentType" NOT NULL DEFAULT 'MANUAL_TOPUP',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Payment_stripePaymentIntentId_key" ON "Payment"("stripePaymentIntentId");
CREATE UNIQUE INDEX "Payment_stripeCheckoutSessionId_key" ON "Payment"("stripeCheckoutSessionId");
CREATE INDEX "Payment_customerId_createdAt_idx" ON "Payment"("customerId", "createdAt");
CREATE INDEX "Payment_status_idx" ON "Payment"("status");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT payment_amount_pos CHECK ("amount" > 0);

-- CreateTable ProcessedWebhookEvent
CREATE TABLE "ProcessedWebhookEvent" (
  "id" TEXT NOT NULL,
  "stripeEventId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessedWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProcessedWebhookEvent_stripeEventId_key" ON "ProcessedWebhookEvent"("stripeEventId");
