/**
 * Browser/WebView microphone recorder that encodes canonical 16kHz mono PCM16 WAV bytes
 * (directly accepted by DeepSeek `/v1/tools/asr` and local Whisper/FunASR servers),
 * plus a clean Base64 audio player for cached TTS audio.
 */

export interface WavRecorderHandle {
  stop: () => Promise<Uint8Array>;
  /** Capture path actually selected for this recording (diagnostic). */
  engine: 'AudioWorklet' | 'ScriptProcessor';
}

export const MAX_RECORDING_SECONDS = 300;
export const MIN_RECORDING_SAMPLES = 1600;
export const MAX_ESTIMATED_NARRATION_MS = 30 * 60 * 1000;
export const MICROPHONE_PERMISSION_TIMEOUT_MS = 15_000;

export async function startWavRecording(options?: {
  permissionTimeoutMs?: number;
}): Promise<WavRecorderHandle> {
  const requested = options?.permissionTimeoutMs ?? MICROPHONE_PERMISSION_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(requested) && requested > 0
    ? requested
    : MICROPHONE_PERMISSION_TIMEOUT_MS;
  const permissionRequest = navigator.mediaDevices.getUserMedia({ audio: true });
  let permissionTimer: ReturnType<typeof setTimeout> | null = null;
  const stream = await new Promise<MediaStream>((resolve, reject) => {
    let settled = false;
    permissionTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('等待麦克风权限超时，请检查系统隐私授权后重试'));
    }, timeoutMs);
    permissionRequest.then(
      (granted) => {
        if (settled) {
          // The caller already timed out/unmounted. Release a permission that
          // arrives late instead of leaving the microphone indicator active.
          granted.getTracks().forEach((track) => track.stop());
          return;
        }
        settled = true;
        if (permissionTimer !== null) clearTimeout(permissionTimer);
        resolve(granted);
      },
      (error) => {
        if (settled) return;
        settled = true;
        if (permissionTimer !== null) clearTimeout(permissionTimer);
        reject(error);
      },
    );
  });
  let audioCtx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let workletNode: AudioWorkletNode | null = null;
  try {
    audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') {
      // Mobile WebViews can create an AudioContext in suspended state after
      // the async getUserMedia gap. Without resuming, the capture graph is
      // connected but emits zero samples and is misreported as "too short".
      let resumeTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        await Promise.race([
          audioCtx.resume(),
          new Promise<never>((_, reject) => {
            resumeTimer = setTimeout(
              () => reject(new Error('音频输入尚未就绪，请再次点击麦克风重试')),
              900,
            );
          }),
        ]);
      } finally {
        if (resumeTimer !== null) clearTimeout(resumeTimer);
      }
      if (audioCtx.state === 'suspended') {
        throw new Error('音频输入尚未就绪，请再次点击麦克风重试');
      }
    }
    source = audioCtx.createMediaStreamSource(stream);
    // Prefer an AudioWorklet capture processor; the deprecated main-thread
    // ScriptProcessor remains a fallback for old/unsupported WebViews.
    if (audioCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        // Keep the processor as a same-origin static asset: the app CSP
        // allows 'self' scripts/worker modules but deliberately no blob:
        // script execution. A blob module would therefore silently fall back.
        const workletModuleUrl = new URL('/audio-capture-worklet.js', document.baseURI).href;
        await audioCtx.audioWorklet.addModule(workletModuleUrl);
        workletNode = new AudioWorkletNode(audioCtx, 'jingjing-pcm-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          channelCountMode: 'explicit',
          processorOptions: { batchSize: 1024 },
        });
      } catch (error) {
        // CSP/secure-context/legacy implementations can reject worklet module
        // loading. Fall back below without retaining the microphone graph.
        console.warn('[audio] AudioWorklet capture unavailable; using ScriptProcessor fallback', error);
        workletNode = null;
      }
    }
    if (!workletNode) processor = audioCtx.createScriptProcessor(4096, 1, 1);
    console.info(`[audio] WAV capture engine: ${workletNode ? 'AudioWorklet' : 'ScriptProcessor'}`);
  } catch (error) {
    // Permission was granted but graph construction failed: never leave the
    // microphone capture alive or its hardware indicator lit.
    try { (workletNode as unknown as AudioWorkletNode | null)?.disconnect(); } catch { /* not connected */ }
    try { processor?.disconnect(); } catch { /* not connected */ }
    try { source?.disconnect(); } catch { /* not connected */ }
    stream.getTracks().forEach((track) => track.stop());
    if (audioCtx) await audioCtx.close().catch(() => undefined);
    throw error;
  }
  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  let cleaned = false;
  let closePromise: Promise<void> = Promise.resolve();
  const maxSamples = Math.max(1, Math.floor(audioCtx.sampleRate * MAX_RECORDING_SECONDS));
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (processor) {
      processor.onaudioprocess = null;
      try { processor.disconnect(); } catch { /* already disconnected */ }
    }
    if (workletNode) {
      workletNode.port.onmessage = null;
      try { workletNode.disconnect(); } catch { /* already disconnected */ }
    }
    try { source?.disconnect(); } catch { /* already disconnected */ }
    stream.getTracks().forEach((track) => track.stop());
    const ctx = audioCtx;
    closePromise = ctx ? ctx.close().catch(() => undefined) : Promise.resolve();
  };

  const acceptSamples = (data: Float32Array) => {
    const remaining = maxSamples - totalSamples;
    if (remaining <= 0) {
      cleanup();
      return;
    }
    const accepted = remaining < data.length ? data.subarray(0, remaining) : data;
    chunks.push(new Float32Array(accepted));
    totalSamples += accepted.length;
    if (totalSamples >= maxSamples) cleanup();
  };
  if (workletNode) {
    workletNode.port.onmessage = (ev: MessageEvent) => {
      if (ev.data instanceof Float32Array) acceptSamples(ev.data);
    };
    source.connect(workletNode);
    workletNode.connect(audioCtx.destination);
  } else if (processor) {
    processor.onaudioprocess = (ev) => acceptSamples(ev.inputBuffer.getChannelData(0));
    source.connect(processor);
    processor.connect(audioCtx.destination);
  }
  let output: Promise<Uint8Array> | null = null;
  const encodeRecorded = async (srcRate: number): Promise<Uint8Array> => {
    await closePromise;
    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    const minSamples = Math.max(MIN_RECORDING_SAMPLES, Math.round(srcRate * 0.1));
    if (totalLen < minSamples) {
      throw new Error('录音时间太短，请至少说一句完整的话后再结束录音');
    }
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    const resampled = downsampleTo16k(merged, srcRate);
    return encodePcm16Wav(resampled, 16000);
  };

  return {
    engine: workletNode ? 'AudioWorklet' : 'ScriptProcessor',
    stop: () => {
      if (output) return output;
      const srcRate = audioCtx.sampleRate;
      if (workletNode && !cleaned) {
        // Messages already posted by the audio thread queue in order. Ask the
        // processor to emit its sub-batch remainder and acknowledge; drain
        // both it and any completed batches already in flight before closing.
        output = (async () => {
          const port = workletNode!.port;
          await new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              resolve();
            };
            const timer = window.setTimeout(finish, 120);
            port.onmessage = (ev: MessageEvent) => {
              if (ev.data instanceof Float32Array) acceptSamples(ev.data);
              else if (ev.data === 'flushed') finish();
            };
            try { port.postMessage('flush'); } catch { finish(); }
          });
          cleanup();
          return encodeRecorded(srcRate);
        })();
      } else {
        cleanup();
        output = encodeRecorded(srcRate);
      }
      return output;
    },
  };
}

function downsampleTo16k(samples: Float32Array, srcRate: number): Float32Array {
  if (srcRate === 16000) return samples;
  // Simple single-pole low-pass filter (~7.2 kHz cutoff) reduces high-frequency
  // aliasing before decimating 44.1/48 kHz captures down to 16 kHz.
  const filtered =
    srcRate > 16000 ? new Float32Array(samples.length) : samples;
  if (srcRate > 16000) {
    const dt = 1 / srcRate;
    const rc = 1 / (2 * Math.PI * 7200);
    const alpha = dt / (rc + dt);
    let prev = samples[0] ?? 0;
    filtered[0] = prev;
    for (let i = 1; i < samples.length; i++) {
      prev += alpha * (samples[i] - prev);
      filtered[i] = prev;
    }
  }
  const ratio = srcRate / 16000;
  const outLen = Math.max(1, Math.floor(filtered.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(filtered.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += filtered[j];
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

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  // The normal cache/TTS payload is already compact. Only normalize when
  // whitespace is actually present; replace() would otherwise duplicate the
  // entire clip string just to produce an identical copy.
  const compact = /\s/.test(base64) ? base64.replace(/\s+/g, '') : base64;
  const binary = atob(compact);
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
      // base64ToBytes allocates a dedicated, full-length Uint8Array. Passing
      // the view directly to Blob avoids an extra whole-clip ArrayBuffer copy.
      const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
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
  // Never cap a multi-page narration to a short global 24s estimate: doing so
  // compressed nineteen pages into ~1.2s each, so voice-off auto-play raced.
  return Math.max(3500, Math.min(MAX_ESTIMATED_NARRATION_MS, Math.round(estimated)));
}
