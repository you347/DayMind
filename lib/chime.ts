/**
 * 提醒提示音：用 Web Audio 合成轻柔上行音，避免引入音频资源。
 * 浏览器要求先有用户手势才能出声，因此首次交互时调用 primeChime 解锁；
 * 若上下文被挂起（切后台、省电模式），playChime 会先尝试恢复再补播一次。
 */

export type ChimeKind = 'reminder' | 'nudge';

const PATTERNS: Record<ChimeKind, number[]> = {
  reminder: [880, 1174.66],
  nudge: [880, 1108.73, 1318.51],
};

const PEAK_GAIN: Record<ChimeKind, number> = {
  reminder: 0.28,
  nudge: 0.32,
};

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

/** 在任何用户手势里调用，把音频上下文切到可发声状态 */
export function primeChime(): void {
  const ctx = getContext();
  if (!ctx || ctx.state === 'running') return;
  void ctx.resume().catch(() => undefined);
}

function startNotes(ctx: AudioContext, kind: ChimeKind): void {
  const start = ctx.currentTime;
  const peak = PEAK_GAIN[kind];

  PATTERNS[kind].forEach((frequency, index) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;

    const noteStart = start + index * 0.16;
    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.exponentialRampToValueAtTime(peak, noteStart + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.42);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteStart + 0.5);
  });
}

function play(ctx: AudioContext, kind: ChimeKind, retried = false): void {
  if (ctx.state === 'running') {
    startNotes(ctx, kind);
    return;
  }
  // 挂起状态下先尝试恢复；只补播一次，避免死循环
  if (retried) return;
  void ctx
    .resume()
    .then(() => play(ctx, kind, true))
    .catch(() => undefined);
}

/** 播放提示音；被自动播放策略拦截时静默跳过，不影响提醒本身 */
export function playChime(kind: ChimeKind = 'reminder'): void {
  const ctx = getContext();
  if (!ctx) return;
  play(ctx, kind);
}
