// Offline stereo export. Filtering and oversampling are meter-only paths.
// The rendered audio receives a single, linked gain and no waveshaping.
(() => {
  'use strict';

  const TARGET = -14.5, CEILING = -1.55, MAX_BOOST = 24;
  const FLOOR = -120, OFFSET = -0.691;
  const absoluteGate = 10 ** ((-70 - OFFSET) / 10);

  // BS.1770 K weighting: a high shelf followed by the RLB high-pass.
  // Recompute both biquads for the actual sample rate.
  function filters(rate) {
    const k = Math.tan(Math.PI * 1681.974450955533 / rate);
    const d = k / 0.7071752369554196;
    const h = 10 ** (3.999843853973347 / 20);
    const b = h ** 0.4996667741545416;
    const z = 1 + d + k*k;
    const p = Math.tan(Math.PI * 38.13547087602444 / rate);
    const q = p / 0.5003270373238773;
    const w = 1 + q + p*p;
    return [(h+b*d+k*k)/z, 2*(k*k-h)/z, (h-b*d+k*k)/z,
            2*(k*k-1)/z, (1-d+k*k)/z, 2*(p*p-1)/w, (1-q+p*p)/w];
  }

  function energies(channels, rate) {
    const [b0,b1,b2,a1,a2,c1,c2] = filters(rate);
    const hop = Math.round(rate / 10), n = channels[0].length;
    const sums = new Float64Array(Math.ceil(n / hop));
    for (const x of channels) {
      let u1=0, u2=0, v1=0, v2=0;
      for (let j=0; j<sums.length; j++) {
        const end = Math.min(n, (j+1)*hop);
        let sum = 0;
        for (let i=j*hop; i<end; i++) {
          const y = b0*x[i] + u1;
          u1 = b1*x[i] - a1*y + u2;
          u2 = b2*x[i] - a2*y;
          const v = y + v1;
          v1 = -2*y - c1*v + v2;
          v2 = y - c2*v;
          sum += v*v;
        }
        sums[j] += sum;
      }
    }
    // Full 400 ms windows, 75% overlap. For shorter snippets, meter the
    // available interval with a 10 ms lower bound for isolated impulses.
    if (n < 4*hop) return [sums.reduce((s,v)=>s+v, 0) / Math.max(n, rate*.01)];
    const blocks = [];
    for (let j=3; j<Math.floor(n/hop); j++) {
      blocks.push((sums[j-3]+sums[j-2]+sums[j-1]+sums[j]) / (4*hop));
    }
    return blocks;
  }

  function integrated(blocks, gainDb) {
    const power = 10 ** (gainDb/10);
    function mean(gate) {
      let count=0, sum=0;
      for (const value of blocks) {
        const e = value*power;
        if (e >= gate) { sum += e; count++; }
      }
      return count ? sum/count : 0;
    }
    const first = mean(absoluteGate);
    if (!first) return FLOOR;
    return OFFSET + 10*Math.log10(mean(Math.max(absoluteGate, first/10)));
  }

  // Three intermediate phases plus the original samples give a 4x peak
  // estimate. Blackman-windowed sinc interpolation, unity DC per phase.
  const RADIUS = 16;
  function phase(fraction) {
    const taps = new Float64Array(2*RADIUS);
    let sum = 0;
    for (let j=0; j<taps.length; j++) {
      const t = Math.PI * (j-RADIUS+1-fraction);
      const w = .42 + .5*Math.cos(t/RADIUS) + .08*Math.cos(2*t/RADIUS);
      taps[j] = w * Math.sin(t)/t;
      sum += taps[j];
    }
    return taps.map(v=>v/sum);
  }
  const quarter = phase(.25), half = phase(.5);

  function truePeak(x) {
    let peak = 0;
    for (let i=0; i<x.length; i++) {
      const sample = Math.abs(x[i]);
      if (!Number.isFinite(sample)) throw new Error(tr('The mix contains invalid audio samples.','混音中包含无效采样值。'));
      if (sample > peak) peak = sample;
    }
    if (!peak) return 0;
    // The .75 phase reverses .25 and the .5 kernel is symmetric.
    for (let i=-1; i<x.length; i++) {
      let a=0, b=0, c=0;
      for (let k=0; k<RADIUS; k++) {
        const left = i-k >= 0 ? x[i-k] : 0;
        const right = i+k+1 < x.length ? x[i+k+1] : 0;
        const near = quarter[RADIUS-1-k], far = quarter[RADIUS+k];
        a += near*left + far*right;
        b += half[RADIUS+k]*(left+right);
        c += far*left + near*right;
      }
      peak = Math.max(peak, Math.abs(a), Math.abs(b), Math.abs(c));
    }
    return peak;
  }

  function master(channels, rate=48000) {
    if (!Array.isArray(channels) || channels.length !== 2 ||
        !channels.every(x=>x instanceof Float32Array && x.length===channels[0].length) ||
        !Number.isFinite(rate) || rate < 8000) throw new Error(tr('Use equal-length left and right channels and a valid sample rate.','请提供等长的左右声道和有效采样率。'));
    const blocks = energies(channels, rate);
    if (!blocks.every(Number.isFinite)) throw new Error(tr('The mix contains invalid audio samples.','混音中包含无效采样值。'));
    const input = integrated(blocks, 0);
    const peak = Math.max(truePeak(channels[0]), truePeak(channels[1]));
    if (!Number.isFinite(peak)) throw new Error(tr('The mix contains invalid audio samples.','混音中包含无效采样值。'));
    const db = peak ? 20*Math.log10(peak) : FLOOR;
    // Gated-out silence stays silent. For high crest factors the ceiling
    // takes precedence over target loudness, preserving all transients.
    const gainDb = Math.min(input === FLOOR ? 0 : TARGET-input, CEILING-db, MAX_BOOST);
    const gain = 10 ** (gainDb/20);
    const output = channels.map(x=>{
      const y = new Float32Array(x.length);
      for (let i=0; i<x.length; i++) y[i] = x[i]*gain;
      return y;
    });
    return { channels: output, gainDb, loudness: integrated(blocks, gainDb), peakDb: Math.max(FLOOR,db+gainDb) };
  }

  globalThis.HarmonyLoudness = { master };
})();
