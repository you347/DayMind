// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, requestState } from './api';

const originalPathname = window.location.pathname;
const unauthorized = () =>
  new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: '请先登录' } }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });

/** 响应体只能读一次，所以每次请求都返回一个新的 401 响应 */
const unauthorizedFetch = () => vi.fn().mockImplementation(async () => unauthorized());

let assign: ReturnType<typeof vi.fn>;

/** 把地址栏换成指定路径，并记录整页跳转 */
function stubLocation(pathname: string) {
  assign = vi.fn();
  // 未登录依赖整页跳转：替换 location，避免 jsdom 报 “Not implemented: navigation”
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, pathname, assign },
  });
}

beforeEach(() => {
  stubLocation('/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', originalPathname);
});

describe('接口返回 401 时的整页跳转', () => {
  it('普通页面跳转到登录页', async () => {
    vi.stubGlobal('fetch', unauthorizedFetch());

    await expect(requestState()).rejects.toMatchObject({ status: 401 });
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/login');
  });

  it('灵动岛页面不跳转：悬浮窗只有一条的高度，登录页进去就出不来', async () => {
    stubLocation('/island');
    vi.stubGlobal('fetch', unauthorizedFetch());

    await expect(requestState()).rejects.toMatchObject({ status: 401 });
    expect(assign).not.toHaveBeenCalled();
  });

  it('灵动岛页面仍然把 401 作为错误抛出，交给岛自己切换到未登录提示', async () => {
    stubLocation('/island');
    vi.stubGlobal('fetch', unauthorizedFetch());

    await expect(requestState()).rejects.toBeInstanceOf(ApiError);
    await expect(requestState()).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: '请先登录' });
  });

  it('普通页面的其它错误不触发跳转', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, error: { code: 'INTERNAL', message: '服务暂时不可用' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(requestState()).rejects.toMatchObject({ status: 500 });
    expect(assign).not.toHaveBeenCalled();
  });
});
