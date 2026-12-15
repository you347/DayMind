/**
 * Next.js 启动钩子：进程起来时就把 AI 配置校验一遍。
 *
 * 之前配置错误要等到「第一次对话」才暴露（lib/env.ts 懒校验），
 * 部署后很容易以为服务正常。这里在启动阶段打一条明确日志，
 * 但故意不抛错 —— 本地单机应用不该因为模型没配好就整个起不来。
 */
export async function register(): Promise<void> {
  // 只在 Node.js runtime 执行（edge runtime 不读这些变量）
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { EnvError, getAiEnv } = await import('./lib/env');
  const { isMailConfigured } = await import('./lib/mail/config');
  const { startReminderScheduler } = await import('./lib/reminders/scheduler');

  // 后台提醒调度随进程启动（VAPID 未配置时只打一条 push_disabled 日志）
  try {
    startReminderScheduler();
  } catch (error) {
    console.error('[startup] 提醒调度器启动失败', error);
  }

  try {
    const env = getAiEnv();
    // 只记录来源主机，避免把可能带在 URL 里的密钥写进日志
    let aiHost = 'unknown';
    try {
      aiHost = new URL(env.AI_API_URL).host;
    } catch {
      aiHost = 'invalid-url';
    }
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        scope: 'startup',
        level: 'info',
        event: 'config_ok',
        aiModel: env.AI_MODEL,
        aiHost,
        mailConfigured: isMailConfigured(),
      }),
    );
  } catch (error) {
    const detail = error instanceof EnvError ? error.message : '环境变量校验失败';
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        scope: 'startup',
        level: 'error',
        event: 'config_error',
        detail,
        hint: '复制 .env.example 为 .env.local，并填写 AI_API_URL / AI_MODEL 后重启',
      }),
    );
  }
}
