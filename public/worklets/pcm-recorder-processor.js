/**
 * public/worklets/pcm-recorder-processor.js
 *
 * AudioWorkletProcessor that downsamples incoming microphone audio
 * to 16 kHz 16-bit PCM and sends it in chunks to the main thread.
 */

class PcmRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048; // ~128ms at 16kHz
    this.outputBuffer = new Int16Array(this.bufferSize);
    this.outputIndex = 0;
    // Read position carried between 128-sample blocks, so 44.1/48 kHz mics come out at exactly 16 kHz
    this.readPos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const inputData = input[0]; // Float32Array channel 0
    const sampleRateRatio = sampleRate / 16000;

    let i = this.readPos;
    for (; i < inputData.length; i += sampleRateRatio) {
      const sample = Math.max(-1, Math.min(1, inputData[Math.floor(i)]));
      // Convert Float32 (-1.0 to 1.0) to Int16 (-32768 to 32767)
      this.outputBuffer[this.outputIndex++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;

      if (this.outputIndex >= this.bufferSize) {
        // Send buffer copy to main thread
        const chunk = new Int16Array(this.outputBuffer);
        this.port.postMessage(chunk.buffer, [chunk.buffer]);
        this.outputIndex = 0;
      }
    }
    this.readPos = i - inputData.length;

    return true;
  }
}

registerProcessor("pcm-recorder-processor", PcmRecorderProcessor);
