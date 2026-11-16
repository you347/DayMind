-- 天气城市偏好：空字符串表示使用服务端 WEATHER_CITY，未配置时默认北京
ALTER TABLE "Preference" ADD COLUMN "city" TEXT NOT NULL DEFAULT '';
