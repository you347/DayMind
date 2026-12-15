-- 登录账号（username）：注册必填、唯一、统一小写。
--
-- 已有数据只有迁移时创建的 legacy-owner 占位账号，这里给它一个可读的账号名；
-- 其它历史行（理论上不存在）用 id 前缀兜底，避免唯一索引建不起来。

ALTER TABLE "User" ADD COLUMN "username" TEXT NOT NULL DEFAULT '';

UPDATE "User"
SET "username" = CASE
  WHEN "id" = 'legacy-owner' THEN 'legacy-owner'
  ELSE 'user_' || substr("id", 1, 12)
END
WHERE "username" = '';

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
