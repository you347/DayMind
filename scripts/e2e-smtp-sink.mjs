#!/usr/bin/env node
/**
 * E2E 专用 SMTP sink：只接收、不投递。
 *
 * 忘记密码流程需要真实的 SMTP 往返，但测试不能依赖外网邮箱：
 * 这里实现一个最小可用的 SMTP 服务（EHLO / AUTH PLAIN|LOGIN / MAIL / RCPT / DATA），
 * 把每封邮件的原文追加写到 .e2e-inbox.log，用 ---MESSAGE-END--- 分隔。
 *
 * 用法：node scripts/e2e-smtp-sink.mjs
 * 退出：SIGTERM / SIGINT 时关闭监听并结束进程（Windows 下由 child.kill() 触发）。
 */
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';

const HOST = '127.0.0.1';
const PORT = Number(process.env.E2E_SMTP_PORT ?? 2525);
const INBOX = resolve(process.cwd(), '.e2e-inbox.log');
const MESSAGE_END = '---MESSAGE-END---';

/** 单连接状态：DATA 模式、SMTP AUTH 多步交互 */
function handleConnection(socket) {
  socket.setEncoding('utf8');
  socket.write('220 daymind-e2e ESMTP sink\r\n');

  let buffer = '';
  let inData = false;
  let messageLines = [];
  /** null | 'plain' | 'username' | 'password' */
  let authStage = null;

  const reply = (line) => socket.write(`${line}\r\n`);

  const finishMessage = () => {
    // 以 CRLF 还原原文，方便测试侧按行解析
    appendFileSync(INBOX, `${messageLines.join('\r\n')}\r\n${MESSAGE_END}\r\n`);
    messageLines = [];
  };

  socket.on('data', (chunk) => {
    buffer += chunk;

    for (;;) {
      const index = buffer.indexOf('\n');
      if (index === -1) return;

      const rawLine = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);

      if (inData) {
        if (rawLine === '.') {
          inData = false;
          finishMessage();
          reply('250 2.0.0 OK: queued as e2e');
          continue;
        }
        // SMTP 点点转义：以 "." 开头的行要还原一个点
        messageLines.push(rawLine.startsWith('.') ? rawLine.slice(1) : rawLine);
        continue;
      }

      // AUTH 多步交互：先到的行是凭据，不是命令
      if (authStage === 'plain') {
        authStage = null;
        reply('235 2.7.0 Authentication successful');
        continue;
      }
      if (authStage === 'username') {
        authStage = 'password';
        reply('334 UGFzc3dvcmQ6');
        continue;
      }
      if (authStage === 'password') {
        authStage = null;
        reply('235 2.7.0 Authentication successful');
        continue;
      }

      const upper = rawLine.toUpperCase();

      if (upper.startsWith('EHLO')) {
        reply('250-daymind-e2e');
        reply('250-AUTH PLAIN LOGIN');
        reply('250-8BITMIME');
        reply('250-SIZE 10485760');
        reply('250 OK');
        continue;
      }
      if (upper.startsWith('HELO')) {
        reply('250 daymind-e2e');
        continue;
      }
      if (upper.startsWith('AUTH PLAIN')) {
        const token = rawLine.slice('AUTH PLAIN'.length).trim();
        if (token) reply('235 2.7.0 Authentication successful');
        else {
          authStage = 'plain';
          reply('334 ');
        }
        continue;
      }
      if (upper.startsWith('AUTH LOGIN')) {
        authStage = 'username';
        reply('334 VXNlcm5hbWU6');
        continue;
      }
      if (upper.startsWith('MAIL FROM')) {
        reply('250 2.1.0 Sender OK');
        continue;
      }
      if (upper.startsWith('RCPT TO')) {
        reply('250 2.1.5 Recipient OK');
        continue;
      }
      if (upper.startsWith('DATA')) {
        inData = true;
        messageLines = [];
        reply('354 End data with <CR><LF>.<CR><LF>');
        continue;
      }
      if (upper.startsWith('RSET')) {
        messageLines = [];
        reply('250 2.0.0 OK');
        continue;
      }
      if (upper.startsWith('NOOP')) {
        reply('250 2.0.0 OK');
        continue;
      }
      if (upper.startsWith('STARTTLS')) {
        // 测试刻意使用明文 2525 端口，不提供 STARTTLS
        reply('454 4.7.0 TLS not available');
        continue;
      }
      if (upper.startsWith('QUIT')) {
        reply('221 2.0.0 Bye');
        socket.end();
        return;
      }
      reply('502 5.5.1 Command not recognised');
    }
  });

  socket.on('error', () => socket.destroy());
}

const server = createServer(handleConnection);

server.on('error', (error) => {
  console.error(`[e2e-smtp] 监听 ${HOST}:${PORT} 失败：${error.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[e2e-smtp] listening on ${HOST}:${PORT}，邮件写入 ${INBOX}`);
});

function shutdown(signal) {
  console.log(`[e2e-smtp] 收到 ${signal}，关闭监听`);
  server.close(() => process.exit(0));
  // 有长连接时 close 会挂住，兜底强制退出
  setTimeout(() => process.exit(0), 1_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
