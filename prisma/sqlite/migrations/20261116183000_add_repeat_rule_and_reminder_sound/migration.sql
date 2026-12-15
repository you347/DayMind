-- 任务重复规则：none | daily | weekdays | weekly（新建时展开为未来 30 天的独立任务）
ALTER TABLE "Task" ADD COLUMN "repeatRule" TEXT NOT NULL DEFAULT 'none';

-- 提醒提示音开关
ALTER TABLE "Preference" ADD COLUMN "reminderSound" BOOLEAN NOT NULL DEFAULT true;
