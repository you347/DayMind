import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, guardWrite, readJsonBody } from './http';

function makeRequest(options: {
  headers?: Record<string, string>;
  body?: string;
  method?: string;
} = {}): Request {
  return new Request('http://localhost:3000/api/tasks', {
    method: options.method ?? 'POST',
    headers: options.headers,
    body: options.body,
  });
}

describe('guardWrite', () => {
  it('放行同源浏览器请求', () => {
    const blocked = guardWrite(
      makeRequest({
        headers: {
          origin: 'http://localhost:3000',
          host: 'localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
    );
    expect(blocked).toBeNull();
  });

  it('放行没有 Origin / Sec-Fetch-Site 的脚本请求', () => {
    expect(guardWrite(makeRequest())).toBeNull();
  });

  it('拒绝浏览器标记为跨站的请求', () => {
    const blocked = guardWrite(makeRequest({ headers: { 'sec-fetch-site': 'cross-site' } }));
    expect(blocked?.status).toBe(403);
  });

  it('拒绝 Origin 与 Host 不一致的请求（CSRF / DNS rebinding）', () => {
    const blocked = guardWrite(
      makeRequest({ headers: { origin: 'http://evil.example', host: 'localhost:3000' } }),
    );
    expect(blocked?.status).toBe(403);
  });

  it('拒绝无法解析的 Origin', () => {
    const blocked = guardWrite(makeRequest({ headers: { origin: 'null', host: 'localhost:3000' } }));
    expect(blocked?.status).toBe(403);
  });

  it('反向代理场景信任 x-forwarded-host', () => {
    const blocked = guardWrite(
      makeRequest({
        headers: {
          origin: 'https://daymind.example.com',
          host: '127.0.0.1:3000',
          'x-forwarded-host': 'daymind.example.com',
        },
      }),
    );
    expect(blocked).toBeNull();
  });
});

describe('readJsonBody', () => {
  it('解析合法 JSON', async () => {
    const result = await readJsonBody(makeRequest({ body: '{"a":1}' }));
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.value).toEqual({ a: 1 });
  });

  it('拒绝非法 JSON', async () => {
    const result = await readJsonBody(makeRequest({ body: '{oops' }));
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.response.status).toBe(400);
  });

  it('流式读取时也拦截超过上限的请求体', async () => {
    const result = await readJsonBody(
      makeRequest({ body: JSON.stringify({ text: 'x'.repeat(MAX_BODY_BYTES) }) }),
    );
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.response.status).toBe(413);
  });

  it('声明长度超限时直接拒绝，不读取请求体', async () => {
    const result = await readJsonBody(
      makeRequest({ headers: { 'content-length': String(MAX_BODY_BYTES + 1) }, body: '{}' }),
    );
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.response.status).toBe(413);
  });

  it('支持按接口指定更小的上限', async () => {
    const result = await readJsonBody(makeRequest({ body: JSON.stringify({ a: 'x'.repeat(200) }) }), 64);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.response.status).toBe(413);
  });
});
