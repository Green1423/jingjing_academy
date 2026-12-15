/**
 * Browser/WebView microphone recorder that encodes canonical 16kHz mono PCM16 WAV bytes
 * (directly accepted by DeepSeek `/v1/tools/asr` and local Whisper/FunASR servers),
 * plus a clean Base64 audio player for cached TTS audio.
 */

export interface WavRecorderHandle {
  stop: () => Promise<Uint8Array>;
}

export async function startWavRecording(): Promise<WavRecorderHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];

  processor.onaudioprocess = (ev) => {
    const data = ev.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  return {
    stop: async () => {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const srcRate = audioCtx.sampleRate;
      await audioCtx.close();

      const totalLen = chunks.reduce((s, c) => s + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const resampled = downsampleTo16k(merged, srcRate);
      return encodePcm16Wav(resampled, 16000);
    },
  };
}

function downsampleTo16k(samples: Float32Array, srcRate: number): Float32Array {
  if (srcRate === 16000) return samples;
  const ratio = srcRate / 16000;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : 0;
  }
  return out;
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    pos += 2;
  }
  return new Uint8Array(buffer);
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let activeAudioResolve: ((completedNaturally: boolean) => void) | null = null;

export function stopActiveAudio(): void {
  if (activeAudioEl) {
    activeAudioEl.onended = null;
    activeAudioEl.onerror = null;
    activeAudioEl.pause();
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if (activeAudioResolve) {
    const r = activeAudioResolve;
    activeAudioResolve = null;
    r(false);
  }
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function playBase64Audio(base64: string, mimeType: string): Promise<boolean> {
  stopActiveAudio();
  return new Promise<boolean>((resolve) => {
    let el: HTMLAudioElement;
    let objectUrl: string | null = null;
    try {
      // Blob URLs are far more reliable than giant `data:` URLs for MP3/WAV audio in
      // WebView2, and avoid CSP ambiguity (media-src blob: is allowed explicitly).
      const bytes = base64ToBytes(base64);
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([buffer], { type: mimeType || 'audio/mpeg' });
      objectUrl = URL.createObjectURL(blob);
      activeAudioUrl = objectUrl;
      el = new Audio(objectUrl);
      activeAudioEl = el;
    } catch {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      activeAudioUrl = null;
      activeAudioEl = null;
      resolve(false);
      return;
    }
    activeAudioResolve = resolve;

    const finish = (completedNaturally: boolean) => {
      if (activeAudioEl === el) {
        activeAudioEl = null;
      }
      if (objectUrl && activeAudioUrl === objectUrl) {
        URL.revokeObjectURL(objectUrl);
        activeAudioUrl = null;
      }
      if (activeAudioResolve === resolve) {
        activeAudioResolve = null;
      }
      resolve(completedNaturally);
    };

    el.onended = () => finish(true);
    el.onerror = () => finish(false);
    el.play().catch(() => finish(false));
  });
}

/**
 * Estimates comfortable reading/speaking duration (ms) from narration text
 * when TTS is disabled or unavailable, used for automatic Step progression.
 */
export function estimateNarrationMs(text: string): number {
  const clean = text
    .replace(/\$\$[\s\S]*?\$\$/g, ' 公式 ')
    .replace(/\$[^$\n]+\$/g, ' 公式 ')
    .replace(/[#>*`_~\-\[\]()]/g, ' ')
    .trim();
  if (!clean) return 3500;
  const cjkChars = (clean.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const latinWords = clean
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  const estimated = cjkChars * 195 + latinWords * 265 + 1600;
  return Math.max(3500, Math.min(24000, Math.round(estimated)));
}
