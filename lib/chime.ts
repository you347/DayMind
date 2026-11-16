/**
 * 提醒提示音：用 Web Audio 合成两声轻柔上行音，避免引入音频资源。
 * 浏览器要求先有用户手势才能出声，因此组件挂载时调用 primeChime 解锁。
 */

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  context ??= new Ctor();
  return context;
}

/** 首次用户交互时解锁音频上下文 */
export function primeChime(): void {
  const ctx = getContext();
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

/** 播放提示音；受自动播放策略限制时静默跳过 */
export function playChime(): void {
  const ctx = getContext();
  if (!ctx || ctx.state !== 'running') return;

  const start = ctx.currentTime;
  [880, 1174.66].forEach((frequency, index) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;

    const noteStart = start + index * 0.18;
    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.exponentialRampToValueAtTime(0.18, noteStart + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.45);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteStart + 0.5);
  });
}
