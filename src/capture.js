// Raw mono capture for the live pitch view. The graph never routes microphone
// audio to the speakers. Both processors leave their output buffer silent.
(() => {
  'use strict';
  const OUTPUT_RATE = 48000, LIMIT = 60;
  const abort = () => new DOMException(tr('Recording canceled.','已取消录音。'), 'AbortError');
  const interrupted = () => new Error(tr('Recording stopped unexpectedly. Check your microphone and try again.','录音意外中断，请检查麦克风后重试。'));

  // The processor is embedded so a standalone file:// page needs no network.
  function workletModule() {
    class Microphone extends AudioWorkletProcessor {
      constructor(options) {
        super();
        this.remaining = options.processorOptions.limit;
        this.size = 128 * Math.max(1, Math.round(sampleRate * .028 / 128));
        this.block = new Float32Array(this.size);
        this.used = 0;
        this.port.onmessage = () => {
          this.remaining = 0;
          this.send();
          this.port.postMessage(null);
        };
      }
      send() {
        if (!this.used) return;
        const chunk = this.used === this.size ? this.block : this.block.slice(0, this.used);
        this.port.postMessage(chunk, [chunk.buffer]);
        this.block = new Float32Array(this.size);
        this.used = 0;
      }
      process(inputs) {
        const input = inputs[0]?.[0];
        if (!input) return this.remaining > 0;
        for (let i = 0; i < input.length && this.remaining; ) {
          const n = Math.min(input.length - i, this.size - this.used, this.remaining);
          this.block.set(input.subarray(i, i+n), this.used);
          i += n;
          this.used += n;
          this.remaining -= n;
          if (this.used === this.size || !this.remaining) this.send();
        }
        return this.remaining > 0;
      }
    }
    registerProcessor('harmony-microphone', Microphone);
  }

  async function render(chunks, total, rate) {
    if (!total) return new Float32Array();
    const length = Math.min(OUTPUT_RATE * LIMIT, Math.round(total * OUTPUT_RATE / rate));
    const ctx = rate === OUTPUT_RATE ? null : new OfflineAudioContext(1, length, OUTPUT_RATE);
    const buffer = ctx?.createBuffer(1, total, rate);
    const samples = buffer ? buffer.getChannelData(0) : new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    chunks.length = 0;
    if (!ctx) return samples;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start();
    return (await ctx.startRendering()).getChannelData(0).slice();
  }

  function create({onFrame=()=>{}, onEnd=()=>{}, onError=()=>{}} = {}) {
    let phase = 'idle', ctx, stream, source, node, track;
    let rate, total = 0, limit, rejectStart, flushed, result, fault;
    const chunks = [];
    const stop = s => s?.getTracks().forEach(t => t.stop());
    function release() {
      globalThis.removeEventListener('pagehide', cancel);
      if (track) track.onended = null;
      if (ctx) ctx.onstatechange = null;
      if (node?.port) {
        node.onprocessorerror = null;
        node.port.onmessage = null;
        node.port.close();
      } else if (node) node.onaudioprocess = null;
      source?.disconnect();
      node?.disconnect();
      stop(stream);
      if (ctx && ctx.state !== 'closed') ctx.close().catch(()=>{});
      source = node = stream = track = ctx = null;
      flushed?.();
    }
    function cancel() {
      if (['done','cancelled','failed'].includes(phase)) return;
      phase = 'cancelled';
      chunks.length = 0;
      rejectStart?.(abort());
      release();
    }
    function fail(error = interrupted()) {
      if (!['starting','recording','finishing'].includes(phase)) return;
      const notify = phase === 'recording';
      phase = 'failed';
      fault = error;
      chunks.length = 0;
      rejectStart?.(error);
      release();
      if (notify) onError(error);
    }
    function receive(data) {
      if (!['recording','finishing'].includes(phase) || total >= limit) return;
      const frame = data.length > limit - total ? data.slice(0, limit-total) : data;
      // Keep a private copy. The live analyzer may transfer its buffer to a worker.
      chunks.push(frame.slice());
      total += frame.length;
      try { onFrame(frame, rate, total); }
      catch (error) { fail(error); return; }
      if (total === limit && phase === 'recording') {
        phase = 'full';
        release();
        onEnd();
      }
    }

    async function processor(context) {
      if (context.audioWorklet && globalThis.AudioWorkletNode) {
        const code = '(' + workletModule.toString() + ')()';
        // Chrome rejects blob:null module URLs for file:// audio worklets.
        const local = globalThis.location?.protocol === 'file:';
        const url = local ? 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
          : URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
        try {
          await context.audioWorklet.addModule(url);
          if (phase !== 'starting') throw abort();
          const p = new AudioWorkletNode(context, 'harmony-microphone', {
            numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1],
            channelCount:1, channelCountMode:'explicit', processorOptions:{limit}
          });
          p.port.onmessage = e => e.data === null ? flushed?.() : receive(e.data);
          p.onprocessorerror = () => fail();
          return p;
        } catch (error) {
          if (phase !== 'starting' || !context.createScriptProcessor) throw error;
        } finally { if (!local) URL.revokeObjectURL(url); }
      }
      const size = 2 ** Math.round(Math.log2(rate * .028));
      const p = context.createScriptProcessor(Math.max(256, Math.min(16384, size)), 1, 1);
      p.onaudioprocess = e => {
        e.outputBuffer.getChannelData(0).fill(0);
        receive(e.inputBuffer.getChannelData(0).slice());
      };
      return p;
    }
    async function start() {
      if (phase !== 'idle') throw abort();
      phase = 'starting';
      globalThis.addEventListener('pagehide', cancel);
      try {
        if (!navigator.mediaDevices?.getUserMedia || !globalThis.AudioContext)
          throw new Error(tr('Your browser does not support microphone recording.','当前浏览器不支持麦克风录音。'));
        ctx = new AudioContext({latencyHint:'interactive'});
        rate = ctx.sampleRate;
        limit = Math.round(rate * LIMIT);
        // Start both operations in the click task. Permission prompts cannot
        // be dismissed programmatically, so dispose any stream arriving late.
        const waiting = new Promise((_, reject) => { rejectStart = reject; });
        const ready = Promise.all([
          ctx.resume(),
          navigator.mediaDevices.getUserMedia({audio:{
            channelCount:1, echoCancellation:false, noiseSuppression:false, autoGainControl:false
          }}).then(s => {
            if (phase !== 'starting') { stop(s); return; }
            stream = s;
            track = s.getAudioTracks()[0];
            if (!track || track.readyState === 'ended') throw interrupted();
            track.onended = () => fail();
          }),
          processor(ctx).then(p => {
            if (phase === 'starting') node = p;
            else p.port?.close();
          })
        ]);
        await Promise.race([waiting, ready]);
        if (phase !== 'starting') throw fault || abort();
        if (ctx.state !== 'running' || track.readyState === 'ended') throw interrupted();
        source = ctx.createMediaStreamSource(stream);
        source.connect(node);
        node.connect(ctx.destination);
        ctx.onstatechange = () => {
          if (ctx && ctx.state !== 'running') fail();
        };
        phase = 'recording';
      } catch (error) {
        if (phase === 'starting') { phase = 'failed'; release(); }
        throw error;
      } finally { rejectStart = null; }
    }
    async function finish() {
      if (phase === 'cancelled') throw abort();
      if (result) return result;
      if (phase !== 'recording' && phase !== 'full') throw fault || new Error(tr('Recording has not started yet.','录音尚未开始。'));
      phase = 'finishing';
      result = (async () => {
        try {
          if (node?.port) {
            // Drain the last partial worklet block. A suspended audio thread
            // must not leave the microphone open indefinitely.
            await new Promise(resolve => {
              const timer = setTimeout(resolve, 150);
              flushed = () => { clearTimeout(timer); resolve(); };
              node.port.postMessage('finish');
            });
          }
        } finally { release(); }
        if (phase === 'cancelled') throw abort();
        if (fault) throw fault;
        const samples = await render(chunks, total, rate);
        if (phase === 'cancelled') throw abort();
        phase = 'done';
        return samples;
      })();
      return result;
    }
    return {start,cancel,finish};
  }
  globalThis.HarmonyCapture = {create};
})();
