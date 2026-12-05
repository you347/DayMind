-- 浏览器定位坐标；null 表示未设置，天气查询时回退到城市
ALTER TABLE "Preference" ADD COLUMN "latitude" REAL;
ALTER TABLE "Preference" ADD COLUMN "longitude" REAL;