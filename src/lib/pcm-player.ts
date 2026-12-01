/**
 * src/lib/pcm-player.ts
 *
 * Web Audio player for streaming 24 kHz 16-bit linear PCM audio from Gemini Live API.
 * Features:
 * - Gapless sequential AudioBuffer scheduling.
 * - Instant interruption cancellation (stops all active & queued sources immediately).
 */

export class PcmPlayer {
  private audioCtx: AudioContext | null = null;
  private nextPlayTime: number = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private sampleRate: number = 24000;
  private isInterrupted: boolean = false;

  constructor(sampleRate = 24000) {
    this.sampleRate = sampleRate;
  }

  private initContext() {
    if (!this.audioCtx || this.audioCtx.state === "closed") {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AudioCtx({ sampleRate: this.sampleRate });
      this.nextPlayTime = this.audioCtx.currentTime;
    }
    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
  }

  /**
   * Create and resume the audio output early, so the first reply is not lost
   * to a paused audio context on phones.
   */
  prime() {
    try {
      this.initContext();
    } catch {
      // no audio output available; feedChunk will try again
    }
  }

  /**
   * Milliseconds of reply audio still queued to play (0 when silent)
   */
  remainingMs(): number {
    if (!this.audioCtx || this.audioCtx.state === "closed") return 0;
    return Math.max(0, (this.nextPlayTime - this.audioCtx.currentTime) * 1000);
  }

  /**
   * Feed raw base64 or ArrayBuffer 16-bit PCM (24 kHz, 1 channel)
   */
  feedChunk(chunk: string | ArrayBuffer) {
    if (this.isInterrupted) return;
    this.initContext();
    if (!this.audioCtx) return;

    let arrayBuffer: ArrayBuffer;
    if (typeof chunk === "string") {
      const binary = atob(chunk);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      arrayBuffer = bytes.buffer;
    } else {
      arrayBuffer = chunk;
    }

    const int16 = new Int16Array(arrayBuffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768.0;
    }

    const audioBuffer = this.audioCtx.createBuffer(1, float32.length, this.sampleRate);
    audioBuffer.getChannelData(0).set(float32);

    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.audioCtx.destination);

    const currentTime = this.audioCtx.currentTime;
    const startTime = Math.max(currentTime, this.nextPlayTime);
    source.start(startTime);

    this.nextPlayTime = startTime + audioBuffer.duration;
    this.activeSources.push(source);

    source.onended = () => {
      const idx = this.activeSources.indexOf(source);
      if (idx !== -1) {
        this.activeSources.splice(idx, 1);
      }
    };
  }

  /**
   * On "interrupted": stop playback at once, disconnect all sources, clear queue
   */
  interrupt() {
    this.isInterrupted = true;
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
    if (this.audioCtx) {
      this.nextPlayTime = this.audioCtx.currentTime;
    }
    // Allow new chunks after interruption is handled
    setTimeout(() => {
      this.isInterrupted = false;
    }, 50);
  }

  /**
   * Complete close of audio player
   */
  close() {
    this.interrupt();
    if (this.audioCtx && this.audioCtx.state !== "closed") {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
