/**
 * 灵动岛窗口的几何计算。不依赖 Electron，可以单独测试。
 */

/**
 * 把一块 width × height 的区域放进去，位置尽量取 (x, y)，但整块必须留在 area 之内。
 * 区域比 area 还大时，贴着 area 的左上角（此时无法整块放下）。
 */
function clampToArea(x, y, width, height, area) {
  const maxX = area.x + Math.max(0, area.width - width);
  const maxY = area.y + Math.max(0, area.height - height);
  return {
    x: Math.min(Math.max(x, area.x), maxX),
    y: Math.min(Math.max(y, area.y), maxY),
    width,
    height,
  };
}

/** 点是否落在矩形内（左闭右开，与点击区域一致） */
function isPointOverRect(point, rect) {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

module.exports = { clampToArea, isPointOverRect };
