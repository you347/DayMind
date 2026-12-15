// vitest.setup.ts
// 所有测试共用的环境准备，目前只有 jsdom 的能力补齐。

// jsdom 没有布局引擎，因此没有实现 scrollIntoView。
// 组件在输入框聚焦、键盘上下移动选中项时会调用它，这里补上空实现，
// 避免真实浏览器里正常的代码在测试中抛出「未处理的异常」。
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {
    // 测试环境不做滚动
  };
}
