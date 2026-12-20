// Same-origin static AudioWorklet module. Keep this file plain JavaScript:
// it runs on the audio rendering thread, not in the Vite bundle.
class JingjingPcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.batchSize = options.processorOptions?.batchSize || 1024;
    this.buffer = new Float32Array(this.batchSize);
    this.offset = 0;
    this.port.onmessage = (event) => {
      if (event.data !== 'flush') return;
      this.flushPartial();
      this.port.postMessage('flushed');
    };
  }

  flushPartial() {
    if (this.offset === 0) return;
    const tail = this.buffer.slice(0, this.offset);
    this.port.postMessage(tail, [tail.buffer]);
    this.buffer = new Float32Array(this.batchSize);
    this.offset = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    if (input) {
      let i = 0;
      while (i < input.length) {
        const take = Math.min(input.length - i, this.batchSize - this.offset);
        this.buffer.set(input.subarray(i, i + take), this.offset);
        this.offset += take;
        i += take;
        if (this.offset === this.batchSize) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(this.batchSize);
          this.offset = 0;
        }
      }
    }
    const output = outputs[0];
    if (output) for (const channel of output) channel.fill(0);
    return true;
  }
}

registerProcessor('jingjing-pcm-capture', JingjingPcmCapture);
