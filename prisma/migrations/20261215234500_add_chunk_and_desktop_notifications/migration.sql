-- AlterTable
ALTER TABLE "PushSubscription" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'webpush';

-- CreateTable
CREATE TABLE "DesktopNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "DesktopNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChunkReminderDelivery" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChunkReminderDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DesktopNotification_subscriptionId_deliveredAt_idx" ON "DesktopNotification"("subscriptionId", "deliveredAt");

-- CreateIndex
CREATE INDEX "DesktopNotification_userId_deliveredAt_idx" ON "DesktopNotification"("userId", "deliveredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChunkReminderDelivery_taskId_percent_key" ON "ChunkReminderDelivery"("taskId", "percent");

-- CreateIndex
CREATE INDEX "ChunkReminderDelivery_userId_idx" ON "ChunkReminderDelivery"("userId");

-- AddForeignKey
ALTER TABLE "DesktopNotification" ADD CONSTRAINT "DesktopNotification_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "PushSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChunkReminderDelivery" ADD CONSTRAINT "ChunkReminderDelivery_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
