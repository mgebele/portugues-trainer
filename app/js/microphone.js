// Laeuft im Audio-Thread: sammelt das Mikrofon in Stuecken von 100 ms (16 kHz, 16 Bit).
class Microphone extends AudioWorkletProcessor {
  buffer = new Int16Array(1600);
  filled = 0;

  process([[channel]]) {
    for (const value of channel ?? []) {
      this.buffer[this.filled] = Math.max(-1, Math.min(1, value)) * 32767;
      this.filled += 1;
      if (this.filled === this.buffer.length) {
        this.port.postMessage(this.buffer.slice());
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
