-- Preference 与 User 是一对一，直接用 userId 当主键。
-- 之前保留 id @default("default")，多用户时第二行会撞主键，这里去掉冗余主键。

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_Preference" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "displayName" TEXT NOT NULL DEFAULT 'DayMind 用户',
    "tone" INTEGER NOT NULL DEFAULT 35,
    "detailed" BOOLEAN NOT NULL DEFAULT false,
    "energy" INTEGER NOT NULL DEFAULT 75,
    "mood" TEXT NOT NULL DEFAULT 'peaceful',
    "reminderSound" BOOLEAN NOT NULL DEFAULT true,
    "city" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Preference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "new_Preference" (
    "userId", "displayName", "tone", "detailed", "energy", "mood",
    "reminderSound", "city", "updatedAt"
)
SELECT
    "userId", "displayName", "tone", "detailed", "energy", "mood",
    "reminderSound", "city", "updatedAt"
FROM "Preference";

DROP TABLE "Preference";
ALTER TABLE "new_Preference" RENAME TO "Preference";

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
