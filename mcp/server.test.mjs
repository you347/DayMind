/**
 * DayMind MCP server 冒烟测试。
 *
 * 只验证协议层：spawn 独立进程 → initialize → tools/list。
 * 不连接 DayMind 服务，也不需要真实 API Key。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs');
const FAKE_KEY = 'dmak_test_should_never_be_printed_0000000000';

const EXPECTED_TOOLS = [
  'get_state',
  'list_tasks',
  'create_task',
  'update_task',
  'complete_task',
  'delete_task',
  'add_subtask',
  'list_habits',
  'toggle_habit',
  'get_insights',
  'plan_day',
  'reschedule_day',
  'get_conflicts',
  'export_ics',
].sort();

/** 逐行读取 JSON-RPC 响应，按 id 匹配 Promise */
function createClient(child) {
  const pending = new Map();
  const allOutput = [];
  let buffer = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    allOutput.push(chunk);
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(`JSON-RPC error: ${JSON.stringify(message.error)}`));
      else waiter.resolve(message.result);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', () => {});

  return {
    output: () => allOutput.join(''),
    send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    request(id, method, params) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`等待 ${method} 响应超时`));
        }, 15_000);
        pending.set(id, { resolve, reject, timer });
        this.send({ jsonrpc: '2.0', id, method, params });
      });
    },
  };
}

function startServer(env) {
  return spawn(process.execPath, [SERVER_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
}

async function handshake(client) {
  const result = await client.request(1, 'initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'daymind-mcp-test', version: '0.0.0' },
  });
  client.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return result;
}

test('tools/list 返回 14 个 tool，且都带非空 description', async (t) => {
  const child = startServer({ DAYMIND_BASE_URL: 'http://127.0.0.1:9', DAYMIND_API_KEY: FAKE_KEY });
  t.after(() => child.kill());
  const client = createClient(child);

  const init = await handshake(client);
  assert.equal(init.serverInfo?.name, 'daymind-mcp');

  const result = await client.request(2, 'tools/list', {});
  const tools = result.tools ?? [];

  assert.equal(tools.length, 14, `期望 14 个 tool，实际 ${tools.length}`);
  assert.deepEqual(tools.map((tool) => tool.name).sort(), EXPECTED_TOOLS);

  for (const tool of tools) {
    assert.ok(
      typeof tool.description === 'string' && tool.description.trim().length > 20,
      `${tool.name} 的 description 缺失或过于简略`,
    );
    assert.ok(tool.inputSchema && tool.inputSchema.type === 'object', `${tool.name} 缺少 object 型 inputSchema`);
  }

  assert.ok(!client.output().includes(FAKE_KEY), 'API Key 不应出现在 stdout 中');
});

test('未配置 DAYMIND_API_KEY 时 server 仍能完成 initialize 握手', async (t) => {
  const child = startServer({ DAYMIND_BASE_URL: 'http://127.0.0.1:9', DAYMIND_API_KEY: '' });
  t.after(() => child.kill());
  const client = createClient(child);

  const init = await handshake(client);
  assert.equal(init.serverInfo?.name, 'daymind-mcp');
});
