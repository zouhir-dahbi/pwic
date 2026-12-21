/**
 * Keeps an unattended TV display (e.g. Fire Stick + Silk browser) from sleeping and
 * from staying offline. Layers several techniques because no single one works on
 * every device:
 *  1. Screen Wake Lock API
 *  2. A visible (1px) muted <video> fed by a canvas stream, which Chromium treats as
 *     active video playback
 *  3. A looping near-silent <audio> track (needs one remote click on some browsers)
 *  4. Fullscreen
 *  5. A watchdog that revives all of the above
 */

export interface KeepAwakeStatus {
  wakeLock: boolean;
  video: boolean;
  audio: boolean;
  fullscreen: boolean;
  interacted: boolean;
}

function buildSilentWavUrl(): string {
  const sampleRate = 8000;
  const samples = sampleRate * 2;
  const buffer = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples * 2, true);
  // +/-1 LSB (about -90 dB) so the stream is not pure digital silence but is inaudible
  for (let i = 0; i < samples; i++) v.setInt16(44 + i * 2, i % 2 === 0 ? 1 : -1, true);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

export function startKeepAwake(onStatus?: (s: KeepAwakeStatus) => void) {
  const doc = document as any;
  const state: KeepAwakeStatus = { wakeLock: false, video: false, audio: false, fullscreen: false, interacted: false };
  const emit = () => onStatus?.({ ...state });

  // 1. Wake Lock
  let sentinel: any = null;
  async function acquireWakeLock() {
    const nav = navigator as any;
    if (!nav.wakeLock || sentinel || document.visibilityState !== 'visible') return;
    try {
      sentinel = await nav.wakeLock.request('screen');
      state.wakeLock = true;
      sentinel.addEventListener('release', () => { sentinel = null; state.wakeLock = false; emit(); });
      emit();
    } catch {
      sentinel = null;
      state.wakeLock = false;
    }
  }

  // 2. Canvas-driven muted video (autoplay is allowed without a gesture when muted)
  const canvas = document.createElement('canvas');
  canvas.width = 16; canvas.height = 16;
  const ctx = canvas.getContext('2d');
  let tick = 0;
  function paintFrame() {
    if (!ctx) return;
    tick++;
    ctx.fillStyle = tick % 2 ? '#06100d' : '#07110e';
    ctx.fillRect(0, 0, 16, 16);
  }

  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('aria-hidden', 'true');
  video.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.02;pointer-events:none;z-index:-1;';
  try {
    paintFrame();
    const stream = (canvas as any).captureStream?.(2);
    if (stream) video.srcObject = stream;
  } catch { /* unsupported */ }
  document.body.appendChild(video);

  // 3. Near-silent looping audio
  const audio = new Audio(buildSilentWavUrl());
  audio.loop = true;
  audio.volume = 0.05;
  audio.setAttribute('aria-hidden', 'true');

  async function ensureMedia() {
    if (video.srcObject) {
      paintFrame();
      if (video.paused) { try { await video.play(); } catch { /* blocked */ } }
      state.video = !video.paused;
    }
    if (audio.paused) { try { await audio.play(); } catch { /* needs gesture */ } }
    state.audio = !audio.paused;
    emit();
  }

  // 4. Fullscreen (always needs a user gesture)
  async function ensureFullscreen() {
    const root = document.documentElement as any;
    const active = !!(document.fullscreenElement || doc.webkitFullscreenElement);
    state.fullscreen = active;
    if (active) return;
    try {
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
      state.fullscreen = !!(document.fullscreenElement || doc.webkitFullscreenElement);
    } catch { /* ignored */ }
  }

  function onInteract() {
    state.interacted = true;
    ensureMedia();
    ensureFullscreen();
    acquireWakeLock();
  }
  ['click', 'keydown', 'pointerdown', 'touchstart'].forEach((evt) =>
    window.addEventListener(evt, onInteract, { passive: true }));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { acquireWakeLock(); ensureMedia(); }
  });
  video.addEventListener('pause', () => setTimeout(ensureMedia, 500));
  audio.addEventListener('pause', () => setTimeout(ensureMedia, 500));
  document.addEventListener('fullscreenchange', () => { state.fullscreen = !!document.fullscreenElement; emit(); });

  // 5. Watchdog
  setInterval(() => { acquireWakeLock(); ensureMedia(); }, 30_000);

  acquireWakeLock();
  ensureMedia();
  ensureFullscreen();

  return state;
}
