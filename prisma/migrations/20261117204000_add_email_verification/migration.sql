-- 邮箱验证与找回密码：User 增加 emailVerified，新增 EmailToken（只存验证码摘要）

ALTER TABLE "User" ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "EmailToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "EmailToken_email_purpose_idx" ON "EmailToken"("email", "purpose");
CREATE INDEX "EmailToken_expiresAt_idx" ON "EmailToken"("expiresAt");
