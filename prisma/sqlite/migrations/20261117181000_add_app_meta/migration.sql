-- 一次性播种标记：避免用 COUNT(*) = 0 猜测是否首次启动
CREATE TABLE "AppMeta" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);
