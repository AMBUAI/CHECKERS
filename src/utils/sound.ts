const SOUND_STORAGE_KEY = 'checkers_sound_enabled';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundEnabled(): boolean {
  try {
    const saved = localStorage.getItem(SOUND_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delaySec = 0,
): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playMoveSound(): void {
  playTone(260, 0.075, 'triangle', 0.07);
}

export function playCaptureSound(): void {
  playTone(340, 0.06, 'triangle', 0.09, 0);
  playTone(210, 0.09, 'sine', 0.08, 0.045);
}

export function playKingSound(): void {
  playTone(440, 0.1, 'sine', 0.08, 0);
  playTone(587.33, 0.14, 'sine', 0.09, 0.07);
}

export function playVictorySound(): void {
  playTone(440, 0.12, 'sine', 0.08, 0);
  playTone(554.37, 0.12, 'sine', 0.08, 0.09);
  playTone(659.25, 0.22, 'sine', 0.09, 0.18);
}

export function playDefeatSound(): void {
  playTone(329.63, 0.14, 'sine', 0.07, 0);
  playTone(261.63, 0.22, 'sine', 0.07, 0.12);
}

export function playIllegalSound(): void {
  playTone(150, 0.09, 'sawtooth', 0.04);
}
