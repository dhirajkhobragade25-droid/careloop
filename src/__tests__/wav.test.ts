import { describe, it, expect } from "vitest";
import { downsample, encodeWav, joinChunks, rmsLevel, bytesToBase64 } from "@/lib/wav";

describe("Voice typing audio helpers", () => {
  it("joins recorded chunks in order", () => {
    const joined = joinChunks([new Float32Array([0.1, 0.2]), new Float32Array([0.3])]);
    expect(Array.from(joined).map((v) => Math.round(v * 10))).toEqual([1, 2, 3]);
  });

  it("downsamples 48 kHz to 16 kHz (one third the samples)", () => {
    const input = new Float32Array(48000).fill(0.5);
    const out = downsample(input, 48000, 16000);
    expect(out.length).toBe(16000);
    expect(Math.round(out[100] * 100)).toBe(50);
  });

  it("tells silence from speech", () => {
    expect(rmsLevel(new Float32Array(1000))).toBe(0);
    expect(rmsLevel(new Float32Array(1000).fill(0.2))).toBeGreaterThan(0.1);
  });

  it("writes a valid 16-bit mono WAV header", () => {
    const wav = encodeWav(new Float32Array(160), 16000);
    const text = (a: number, b: number) => String.fromCharCode(...wav.slice(a, b));
    expect(text(0, 4)).toBe("RIFF");
    expect(text(8, 12)).toBe("WAVE");
    expect(text(36, 40)).toBe("data");
    expect(wav.length).toBe(44 + 160 * 2);
    const view = new DataView(wav.buffer);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(22, true)).toBe(1);
  });

  it("encodes bytes as base64", () => {
    expect(bytesToBase64(new Uint8Array([72, 105]))).toBe("SGk=");
  });
});
