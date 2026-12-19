// A phase-continuous low band, pitch-synchronous vocal-tract pulses and a
// separate aperiodic path. Times on notes / frames are in seconds. Signal
// positions, periods and the internal hop are measured in samples.
(() => {
  'use strict';

  const cache = new WeakMap();
  const TAU = 2 * Math.PI;
  const mix = (a, b, u) => a + u * (b - a);
  // Small, repeatable differences in vowel color, timing and portamento.
  const singers = [
    { color: 0.961, offset: 0.010, bend: 0.79, scoop: 2.05, air: 0.46 },
    { color: 0.995, offset: 0.004, bend: 0.87, scoop: 2.55, air: 0.59 },
    { color: 1.021, offset: -0.005, bend: 0.94, scoop: 3.15, air: 0.68 },
    { color: 1.036, offset: 0.009, bend: 0.91, scoop: 3.25, air: 0.56 },
    { color: 0.974, offset: 0.017, bend: 0.81, scoop: 2.30, air: 0.50 }
  ];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const period = (midi, rate) => rate / (440 * 2 ** ((midi - 69) / 12));
  const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  function sample(values, index) {
    const pos = clamp(index, 0, values.length - 1);
    const i = Math.floor(pos);
    return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * (pos - i);
  }

  // Follow the same part of each glottal pulse. Local correlation corrects
  // the period estimate, while a small prior discourages harmonic jumps.
  function step(x, center, predicted) {
    const p = Math.abs(predicted);
    const radius = Math.ceil(0.14 * p), half = Math.round(0.43 * p);
    const a = Math.round(center), lag = Math.round(predicted);
    if (Math.min(a, a + lag) < half + radius ||
        Math.max(a, a + lag) + half + radius >= x.length) return predicted;
    const stride = Math.max(1, Math.floor(p / 44));
    let best = -Infinity, offset = lag, prev, left, right;
    for (let k = lag - radius; k <= lag + radius; k++) {
      let dot = 0, energy = 1e-15;
      for (let j = a - half; j <= a + half; j += stride) {
        const u = x[j], v = x[j + k];
        dot += u * v;
        energy += u * u + v * v;
      }
      const score = 2 * dot / energy - 0.06 * ((k - predicted) / radius) ** 2;
      if (score > best) {
        offset = k;
        best = score;
        left = prev;
        right = undefined;
      } else if (k === offset + 1) right = score;
      prev = score;
    }
    if (left == null || right == null) return predicted;
    return offset + 0.5 * (right - left) / (2 * best - left - right + 1e-12);
  }

  function markRun(x, filtered, rate, frames, first, last, hop) {
    const start = Math.max(0, Math.round((first - 0.5) * hop));
    const end = Math.min(x.length, Math.round((last + 0.5) * hop));
    const periods = [];
    let best = -1, seed = first;
    for (let j = first; j <= last; j++) {
      const score = (frames[j].rms ?? 1) * (frames[j].confidence ?? 1) ** 2;
      if (score > best) { best = score; seed = j; }
      periods.push(period(frames[j].midi, rate));
    }
    const periodAt = pos => sample(periods, pos / hop - first);
    const radius = periods[seed - first] / 2;
    let anchor = Math.round(seed * hop), peak = -1;
    for (let i = Math.max(start, Math.floor(seed * hop - radius));
         i < Math.min(end, seed * hop + radius); i++) {
      if (Math.abs(x[i]) > peak) { anchor = i; peak = Math.abs(x[i]); }
    }
    const marks = [];
    for (const dir of [-1, 1]) {
      let pos = anchor;
      while (pos >= start && pos < end) {
        const p = periodAt(pos);
        if (dir < 0 || pos !== anchor) marks.push({ pos, p });
        pos += step(filtered, pos, dir * periodAt(pos + dir * p / 2));
      }
      if (dir < 0) marks.reverse();
    }
    return { start, end, marks };
  }

  // Measure harmonic coefficients around a pitch mark, rather than assuming
  // the fundamental is the strongest peak. The two halves of a pulse can have
  // different periods during a scoop. Carry the complex phase across pulses.
  function measure(x, run, rate) {
    const { marks, start, end } = run;
    for (let j = 0; j < marks.length; j++) {
      const m = marks[j];
      m.left = j ? m.pos - marks[j - 1].pos : m.p;
      m.right = j + 1 < marks.length ? marks[j + 1].pos - m.pos : m.p;
      m.p = (m.left + m.right) / 2;
      let a = 0, b = 0, c = 0, d = 0, mass = 1e-12;
      const until = Math.min(end, m.pos + m.right);
      for (let i = Math.max(start, Math.ceil(m.pos - m.left)); i < until; i++) {
        const phase = TAU * (i - m.pos) / (i < m.pos ? m.left : m.right);
        const co = Math.cos(phase), si = Math.sin(phase);
        const w = 1 + Math.cos(0.5 * phase), wx = x[i] * w;
        mass += w;
        a += wx * co;
        b += wx * si;
        c += wx * (2 * co * co - 1);
        d += wx * 2 * co * si;
      }
      // Keep more of H2 when it lies below the first vowel resonance.
      const low = 0.56 * ease((495 - rate / m.p) / 279);
      m.a = 2 * a / mass;
      m.b = 2 * b / mass;
      m.second = 2 * Math.hypot(c,d) / mass;
      m.c = 2 * c * low / mass;
      m.d = 2 * d * low / mass;
    }
  }

  function lowBand(a, b, u, phase) {
    return harmonics(a, b, u, Math.cos(phase), Math.sin(phase));
  }

  function harmonics(a, b, u, co, si) {
    return mix(a.a, b.a, u) * co + mix(a.b, b.b, u) * si
      + mix(a.c, b.c, u) * (2 * co * co - 1) + mix(a.d, b.d, u) * 2 * si * co;
  }

  // Average neighboring cycles at equal glottal phase. What does not repeat
  // (breath, fricatives) is kept in the original time domain, never looped.
  function separate(x, run, tract, air) {
    const { marks, start, end } = run;
    let j = 0;
    for (let i = start; i < end; i++) {
      while (j + 1 < marks.length && marks[j + 1].pos <= i) j++;
      const a = marks[j], b = marks[j + 1] || a;
      const u = (i - a.pos) / (i < a.pos ? a.left : a.right);
      let breath = 0;
      if (j > 0 && j + 2 < marks.length) {
        const before = marks[j - 1], after = marks[j + 2];
        const side = sample(x, mix(before.pos, a.pos, u)) + sample(x, mix(b.pos, after.pos, u));
        breath = 0.32 * (2 * x[i] - side);
      }
      air[i] = breath;
      tract[i] = x[i] - breath - lowBand(a, b, Math.max(0, u), TAU * u);
    }
  }

  // Filter for pulse matching only. Do not darken the voice to suppress
  // sibilants. The separate air channel retains the singer's actual noise.
  function prepare(x, rate, analysis) {
    const cached = cache.get(x);
    if (cached && cached.analysis === analysis && cached.rate === rate) return cached;
    const { frames } = analysis;
    const hop = analysis.hop * rate, runs = [];
    const tract = new Float32Array(x.length), air = x.slice();
    // Once every pitch mark is located, reuse the filter buffer for tract pulses.
    const filtered = tract;
    const cutoff = 1 - Math.exp(-TAU * 2800 / rate);
    let f = 0, g = 0;
    for (let i = 0; i < x.length; i++) {
      f += cutoff * (x[i] - f);
      g += cutoff * (f - g);
      filtered[i] = g;
    }
    let first = 0;
    for (let i = 0; i <= frames.length; i++) {
      if (frames[i]?.midi != null) continue;
      if (first < i) {
        const run = markRun(x, filtered, rate, frames, first, i - 1, hop);
        if (run.marks.length) runs.push(run);
      }
      first = i + 1;
    }
    tract.fill(0);
    for (const run of runs) {
      measure(x, run, rate);
      separate(x, run, tract, air);
    }
    // Reject any pitched leakage in uncertain consonants / breath tails.
    const hp = 1 - Math.exp(-TAU * 1200 / rate);
    f = 0;
    for (let i = 0; i < air.length; i++) {
      f += hp * (air[i] - f);
      air[i] -= f;
    }
    const starts = new Set(analysis.notes.map(n => Math.round(n.start * rate)));
    const ends = new Set(analysis.notes.map(n => Math.round(n.end * rate)));
    const result = { tract, air, runs, hop, rate, analysis, starts, ends };
    cache.set(x, result);
    return result;
  }

  // A continuous reference through a note boundary. Where the singer actually
  // slides between anchors, use their progress instead of a fixed glide time.
  function motion(notes, i, t, actual) {
    const n = notes[i];
    const j = t < (n.start + n.end) / 2 ? i - 1 : i;
    const a = notes[j], b = notes[j + 1];
    if (!a || !b || b.start - a.end > 0.085 || a.midi === b.midi) return { pitch: n.midi };
    const span = b.midi - a.midi;
    const boundary = (a.end + b.start) / 2;
    const width = (b.start - a.end) / 2 + Math.min(0.047 + 0.011 * Math.abs(span),
      0.48 * (a.end - a.start), 0.48 * (b.end - b.start));
    const z = (t - boundary) / width;
    if (Math.abs(z) >= 1) return { pitch: n.midi };
    const timed = ease(0.5 + 0.5 * z);
    const observed = clamp((actual - a.midi) / span, 0, 1);
    const follow = ease((Math.abs(span) - 0.6) / 2) * ease((1 - Math.abs(z)) * 3);
    const u = mix(timed, observed, follow * 0.89);
    return { pitch: mix(a.midi, b.midi, u), boundary, u };
  }

  function target(notes, i, t, ref, voice=null) {
    const n = notes[i];
    const j = t < (n.start + n.end) / 2 ? i - 1 : i;
    const a = notes[j], b = notes[j + 1];
    if (!a || !b || a.midi === b.midi) return n.midi;
    if(voice!=null){
      const width=Math.min(.035+.003*Math.abs(a.midi-b.midi),.4*(a.end-a.start),.4*(b.end-b.start));
      const shift=[.004,.001,-.003,.005,.008][voice];
      const path=ease(.5+(t-a.end-shift)/(2*width));
      const aligned=Math.abs(ref.boundary-a.end)<.012;
      const u=aligned ? mix(path,ref.u,.77) : path;
      return mix(a.midi,b.midi,u);
    }
    if (Math.abs(ref.boundary - a.end) < 0.012) return mix(a.midi, b.midi, ref.u);
    const width = Math.min(0.033 + 0.003 * Math.abs(a.midi - b.midi),
      0.4 * (a.end - a.start), 0.4 * (b.end - b.start));
    return mix(a.midi, b.midi, ease(0.5 + (t - a.end) / (2 * width)));
  }

  function contour(data, notes, lo, hi, singer, index, linked) {
    const {frames,guide,notes:raw}=data.analysis;
    const lead=guide||raw;
    const start = Math.floor(lo / data.hop);
    const pitches = new Float32Array(Math.ceil(hi / data.hop) - start + 1);
    let n = 0, k = 0;
    for (let j = 0; j < pitches.length; j++) {
      const t = clamp((j + start) * data.hop, lo, hi - 1) / data.rate;
      while (n + 1 < notes.length && t >= notes[n].end) n++;
      while (k + 1 < lead.length && 2 * t >= lead[k].end + lead[k + 1].start) k++;
      const actual = frames[start + j]?.midi ?? lead[k].midi;
      const ref = motion(lead, k, t, actual);
      const goal=target(notes,n,t,ref,guide?index:null);
      const d=actual-ref.pitch;
      if(guide){
        // Follow a singer's local tuning and vibrato. A glide on one word
        // must not detune the entire choir on a stationary harmony.
        const f=frames[start+j];
        const rel=ease(((f?.confidence??0)-.58)/.30);
        const adjust=data.analysis.correction?.[start+j]||0;
        const span=goal-ref.pitch;
        const octave=Math.abs(span-12*Math.round(span/12))<.1;
        const voice=notes[n];
        const held=voice.start<lead[k].start-.035 || voice.end>lead[k].end+.035;
        const knee=octave?.46:held?.31:.39;
        const extra=linked?.38:octave?.105:held?.09:.10;
        const amount=Math.abs(d);
        const bounded=amount<=knee ? amount : knee+extra*Math.tanh((amount-knee)/extra);
        // If the slide runs far outside the held pitch, relax towards
        // the centre instead of pinning five voices against a hard clamp.
        const returnToCenter=1-(linked?.36:.64)*ease((amount-.68)/1.05);
        const movement=rel*returnToCenter*Math.sign(d)*bounded;
        pitches[j]=goal+movement+adjust;
        continue;
      }
      const bend=singer.bend*singer.scoop*Math.tanh(d/singer.scoop);
      // Slow intonation drift and a small independent flutter. Do not replace
      // the source's vibrato with a synthetic LFO.
      const drift = 0.023 * Math.sin((3.4 + 0.19 * index) * t + index * 2.15)
        + 0.012 * Math.sin((29.6 + index) * t - 1.9 * index);
      pitches[j] = goal + bend + drift;
    }
    // Remove abrupt single-frame jumps while keeping short turns audible.
    let prev = pitches[0];
    for (let j = 1; j + 1 < pitches.length; j++) {
      const here = pitches[j];
      const next = pitches[j+1];
      // Keep steady vibrato responsive while damping a sudden contour jump.
      const weight = guide ? .12 + .18 * ease(Math.abs(next - prev) - .45) : .22;
      pitches[j] = weight * (prev + next) + (1 - 2 * weight) * here;
      prev = here;
    }
    return { pitches, start };
  }

  // Four-point interpolation for the high band. Interpolate adjacent marks
  // as well, so the spectral envelope does not jump when skipping a period.
  function cubic(x, p) {
    const j = Math.floor(p), t = p - j;
    const a = x[j - 1], b = x[j], c = x[j + 1], d = x[j + 2];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }

  function pulse(x, out, mark, weight, center, target, speed, start, end) {
    if (weight < 0.001) return;
    const radius = clamp(0.7 * target, 0.89 * mark.p / speed, 1.95 * mark.p / speed);
    const overlap = radius / target;
    const gain = weight / (overlap > 1 ? overlap : Math.sqrt(overlap));
    const lo = Math.max(start, Math.ceil(center - radius), Math.ceil(center + (2 - mark.pos) / speed));
    const hi = Math.min(end, Math.ceil(center + radius), Math.ceil(center + (x.length - 4 - mark.pos) / speed));
    const omega = Math.PI / radius;
    // Advance the Hann window by recurrence, resetting at each pulse.
    const step = 2 * Math.cos(omega);
    let prev = Math.cos((lo - center - 1) * omega), now = Math.cos((lo - center) * omega);
    for (let i = lo; i < hi; i++) {
      const d = i - center;
      out[i] += cubic(x, mark.pos + d * speed) * gain * 0.5 * (1 + now);
      const next = step * now - prev;
      prev = now;
      now = next;
    }
  }

  function delay(t, singer, index) {
    return singer.offset + 0.0038 * Math.sin(6.4 * t + index * 1.56)
      + 0.0024 * Math.sin(t * 2.76 - index * 2);
  }

  function voiceRun(x, out, data, run, notes, start, end, index, linked) {
    const singer = singers[index];
    const { air, tract, hop, rate } = data;
    const { marks } = run;
    const curve = contour(data, notes, start, end, singer, index, linked);
    let m = 0, prev;
    const blocks = [];
    const block = Math.round(rate * 0.02);
    for (let pos = start; ; ) {
      const t = pos / rate;
      const timing = delay(t, singer, index) * rate * ease(Math.min(pos - start, end - pos) / (rate * 0.077));
      const source = pos - timing;
      while (m + 1 < marks.length && marks[m + 1].pos < source) m++;
      const left = marks[m], right = marks[m + 1] || left;
      const u = clamp((source - left.pos) / left.right, 0, 1);
      // Bloom staggers articulation while pitches share the lead clock.
      // Sample near the next cycle's midpoint to compensate for its duration.
      const time = data.analysis.guide ? pos + (prev ? pos - prev.pos : left.p) / 2 : source;
      const pitch = sample(curve.pitches, time / hop - curve.start);
      const target = period(pitch, rate);
      const here = { a: mix(left.a, right.a, u), b: mix(left.b, right.b, u),
        c: mix(left.c, right.c, u), d: mix(left.d, right.d, u), pos, source };
      // When shifting up, a strong second harmonic can mask the actual
      // note. Support the existing fundamental in phase, only on those pulses.
      if (data.analysis.guide && target < left.p) {
        const fundamental = Math.hypot(here.a, here.b);
        const second = mix(left.second, right.second, u);
        const gain = 1 + ease((left.p / target - 1) * 4) *
          clamp(.94 * second / (fundamental + .002) - 1, 0, 7);
        here.a *= gain;
        here.b *= gain;
      }
      const speed = data.analysis.guide ?
        [.925,.971,1.014,1.05,1.005][index]*clamp((left.p/target)**.065,.91,1.047):
        singer.color * clamp((left.p / target) ** 0.045, 0.948, 1.032);
      pulse(tract, out, left, 1 - u, pos, target, speed, start, end);
      pulse(tract, out, right, u, pos, target, speed, start, end);
      if (prev) {
        // Rotate the two low harmonics by one sample at a time. Restart
        // from each fractional pulse position to bound phase error.
        const begin = Math.ceil(prev.pos), stop = Math.min(end, pos);
        const omega = TAU / (pos - prev.pos), co = Math.cos(omega), si = Math.sin(omega);
        let c = Math.cos((begin - prev.pos) * omega), s = Math.sin((begin - prev.pos) * omega);
        for (let i = begin; i < stop; i++) {
          const frac = (i - prev.pos) / (pos - prev.pos);
          const at = mix(prev.source, here.source, frac);
          out[i] += harmonics(prev, here, frac, c, s) + 1.43 * singer.air * sample(air, at);
          const next = c * co - s * si;
          s = s * co + c * si;
          c = next;
        }
      }
      if (pos >= end) break;
      prev = here;
      pos += target;
    }
    // Match gain over overlapping neighborhoods, with no peak-by-peak AGC.
    // A quiet release should stay quiet even after a loud preceding vowel.
    const dcRate = 1 - Math.exp(-TAU * 24 / rate);
    let dc = 0;
    for (let j = start; j < end; j += block) {
      const stop = Math.min(end, j + block);
      const delta = Math.round(rate * delay(j / rate, singer, index)
        * ease(Math.min(j - start, end - stop) / (rate * 0.077)));
      let a = 0, b = 0;
      for (let i = j; i < stop; i++) {
        dc += dcRate * (out[i] - dc);
        out[i] -= dc;
        a += x[i - delta] ** 2;
        b += out[i] ** 2;
      }
      blocks.push({ a, b });
    }
    const levels = blocks.map(({a, b}, i) => {
      const left = blocks[i - 1], right = blocks[i + 1];
      if (left) { a += 0.61 * left.a; b += 0.61 * left.b; }
      if (right) { a += 0.61 * right.a; b += 0.61 * right.b; }
      return clamp(Math.sqrt(a / (b + 1e-12)), 0.56, 1.93);
    });
    // A backing singer entering halfway into a voiced syllable needs a
    // gradual attack. At natural consonants preserve the original transient.
    const attack = Math.min((start === run.start ? 0.006 : data.analysis.guide ? .064+.013*index : .033+.002*index) * rate, 0.28 * (end - start));
    const release = Math.min((end === run.end ? 0.008 : data.analysis.guide ? .103 : .041) * rate, 0.32 * (end - start));
    // The breath envelope moves slowly. Interpolate it each millisecond,
    // keeping both the attack and the release at sample resolution.
    function envelope(i) {
      const phase=(i-start)/(end-start);
      return .81+.21*Math.sin(Math.PI*(phase**(.78+.17*index)))
        +.07*Math.sin(3.8*i/rate+index*1.9);
    }
    const stride=Math.max(1, Math.min(Math.round(rate*.001),Math.ceil((end-start)/32)));
    let to=envelope(start);
    for (let j = start; j < end; j+=stride) {
      const from=to;
      to=envelope(j+stride);
      const stop=Math.min(end,j+stride);
      for(let i=j;i<stop;i++){
        const gain = sample(levels, (i - start) / block - 0.5);
        const breath=data.analysis.guide ? mix(from,to,(i-j)/stride)
          : 1 + 0.042 * Math.sin(3.15 * i / rate + index * 2.2);
        const y = out[i] * gain * breath * ease(Math.min((i - start) / attack, (end - i - 1) / release));
        out[i] = Math.abs(y) <= 0.85 ? y : Math.sign(y) * (0.85 + 0.15 * Math.tanh((Math.abs(y) - 0.85) / 0.15));
      }
    }
  }

  // Only borrow unpitched consonants directly adjacent to sung material.
  // Different articulation delays avoid stacking several identical S sounds.
  function consonants(out, data, start, end, index) {
    const { air, rate } = data;
    const singer = singers[index];
    const offset = Math.round(rate * delay(start / rate, singer, index) * (data.analysis.guide ? .87 : .46));
    const span=end-start-1;
    if(span<=0)return;
    // A fixed delay can crop an entire short fricative. Pin its edges
    // and move only the centre, limiting the change in read speed.
    const shift=clamp(offset,-span*.08,span*.08);
    for (let i = start; i < end; i++) {
      const u=(i-start)/span;
      const s = i - (data.analysis.guide ? shift*4*u*(1-u) : offset);
      if (s < start || s >= end) continue;
      const edge = Math.min(i - start, end - i - 1, s - start, end - s - 1);
      const intensity=data.analysis.guide?1.18*ease((s-start)/Math.min(.014*rate,span*.6))+.18:1;
      out[i] = intensity * singer.air * sample(air,s) * ease(edge / (0.0025 * rate));
    }
  }

  function render(samples, sampleRate, analysis, partNotes, partIndex = 1, linked = false) {
    const out = new Float32Array(samples.length);
    if (!partNotes.length || samples.length < 2 || !analysis.notes.length) return out;
    const data = prepare(samples, sampleRate, analysis);
    let r = 0;
    for (let i = 0; i < partNotes.length;) {
      // Analysis excludes slides between stable pitches. Reconnect those
      // edges only, preserving intentional rests and staggered entrances.
      const notes = [{ ...partNotes[i++] }];
      while (i < partNotes.length) {
        const prev = notes.at(-1), next = partNotes[i];
        const gap = next.start - prev.end;
        if (gap > (analysis.guide ? .035 : .085) || (gap >= 1 / sampleRate &&
            !(data.ends.has(Math.round(prev.end * sampleRate)) &&
              data.starts.has(Math.round(next.start * sampleRate))))) break;
        prev.end = (prev.end + next.start) / 2;
        notes.push({ ...next, start: prev.end });
        i++;
      }
      // A voiced run may begin a syllable before the scored entrance.
      // Clip pitched synthesis to the score, borrowing only adjacent consonants.
      const start = Math.max(0, Math.round(notes[0].start * sampleRate));
      const end = Math.min(samples.length, Math.round(notes.at(-1).end * sampleRate));
      while (r < data.runs.length && data.runs[r].end <= start) r++;
      for (let k = r; k < data.runs.length && data.runs[k].start < end; k++) {
        const run = data.runs[k];
        const lo = Math.max(start, run.start), hi = Math.min(end, run.end);
        if (hi <= lo) continue;
        if (lo === run.start) {
          const left = data.runs[k - 1]?.end ?? 0;
          consonants(out, data, Math.max(left, lo - Math.round(sampleRate * (analysis.guide ? .21 : .085))), lo, partIndex);
        }
        voiceRun(samples, out, data, run, notes, lo, hi, partIndex, linked);
        if (hi === run.end) {
          const right = data.runs[k + 1]?.start ?? samples.length;
          consonants(out, data, hi, Math.min(right, hi + Math.round(sampleRate * (analysis.guide ? .095 : .05))), partIndex);
        }
      }
    }
    return out;
  }

  // Stretch a steady vowel across the response instead of printing the
  // lead's consonants on every part. Sample each pulse only in chronological
  // order; never wrap a short waveform or duplicate a phrase's lyrics.
  function sustain(x,rate,analysis,notes,index,sourceRange) {
    const data=prepare(x,rate,analysis);
    const singer=singers[index];
    const take=data.runs.map(run=>{
      const a=Math.max(run.start/rate,sourceRange?.[0]??0);
      const b=Math.min(run.end/rate,sourceRange?.[1]??x.length/rate);
      let best=null;
      for(const n of analysis.notes){
        const lo=Math.max(a,n.start),hi=Math.min(b,n.end);
        if(hi-lo<.14)continue;
        const score=Math.min(hi-lo,.86)-.013*Math.abs((index===0?49:59)-n.midi);
        if(!best||score>best.score)best={run,lo,hi,score,base:n.midi};
      }
      return best;
    }).filter(Boolean).sort((a,b)=>b.score-a.score)[0];
    if(!take)return null;
    return singVowel(x,rate,analysis,notes,index,data,singer,take);
  }

  function singVowel(x,rate,analysis,notes,index,data,singer,take) {
    const {lo,hi,run,base}=take;
    const marks=run.marks.filter(m=>m.pos/rate>lo+(hi-lo)*.12 && m.pos/rate<hi-(hi-lo)*.14);
    if(marks.length<8)return null;
    const out=new Float32Array(x.length);
    const levels=analysis.levels;
    const reference=levels[Math.floor(levels.length*.59)]||.1;
    for(let i=0;i<notes.length;){
      let j=i+1;
      while(j<notes.length && notes[j].start-notes[j-1].end<.035)j++;
      const group=notes.slice(i,j);
      const start=Math.round(group[0].start*rate),end=Math.min(x.length,Math.round(group.at(-1).end*rate));
      const len=end-start;
      i=j;
      if(len<.115*rate)continue;
      const first=marks[0],last=marks.at(-1);
      let k=0,m=0,prev;
      for(let pos=start;;){
        const t=pos/rate;
        while(k+1<group.length && t>=group[k].end)k++;
        const u=clamp((pos-start)/len,0,1);
        const at=mix(first.pos,last.pos,u);
        while(m<marks.length-2 && marks[m+1].pos<at)m++;
        const left=marks[m],right=marks[m+1];
        const a=clamp((at-left.pos)/left.right,0,1);
        const here={a:mix(left.a,right.a,a),b:mix(left.b,right.b,a),c:mix(left.c,right.c,a),d:mix(left.d,right.d,a),pos};
        const ref=analysis.frames[Math.round(at/data.hop)]?.midi??base;
        const glide=target(group,k,t,{boundary:Infinity});
        const deviation=.29*Math.tanh((ref-base)*1.3) + .078*Math.sin((30+index*.36)*t+index*1.8)
            + .028*Math.sin(4.4*t) - .33*Math.exp(-u*30) - .12*Math.pow(u,8);
        const per=period(glide+deviation,rate);
        const speed=singer.color*clamp((left.p/per)**.14,.78,1.08);
        pulse(data.tract,out,left,1-a,pos,per,speed,start,end);
        pulse(data.tract,out,right,a,pos,per,speed,start,end);
        if(prev)for(let z=Math.ceil(prev.pos);z<Math.min(end,pos);z++){
          const v=(z-prev.pos)/(pos-prev.pos);
          out[z]+=(index===0?1.45:1.15)*lowBand(prev,here,v,TAU*v);
        }
        if(pos>=end)break;
        prev=here;
        pos+=per;
      }
      let power=0;
      for(let z=start;z<end;z++)power+=out[z]*out[z];
      const gain=clamp(reference/Math.sqrt(power/len+1e-9),.32,2.4);
      const attack=Math.min(.14*rate,.29*len),release=Math.min(.16*rate,.34*len);
      const lowpass=1-Math.exp(-TAU*(index===0?1050:2100)/rate);
      let dark=0;
      for(let z=start;z<end;z++){
        const swell=.75+.20*Math.sin(Math.PI*(z-start)/len)+.045*Math.sin(4.13*z/rate+index);
        const edge=ease((z-start)/attack)*ease((end-1-z)/release);
        dark+=lowpass*(out[z]-dark);
        out[z]=dark*gain*edge*swell;
      }
    }
    return out;
  }
  // Make a new pulse grid on the same timeline. Do not pay a pitch
  // correction back by speeding up the second half of a vowel.
  function shiftLead(input, rate, analysis, shift, reference=input) {
    if (!shift.some(v=>Math.abs(v)>.001)) return input.slice();
    const {runs,hop}=prepare(reference,rate,analysis);
    const output=input.slice();
    for(const {marks,start,end} of runs){
      if(marks.length<5)continue;
      const scale=pos=>2**(sample(shift,pos/hop)/1200);
      const grid=[{pos:marks[0].pos,src:marks[0]}];
      // Close on an original epoch, preventing cancellation when returning
      // to the unprocessed release. Distribute a fractional cycle over the
      // already corrected vowels, with no reversal of correction direction.
      let advance=0, mass=0;
      const delta=marks.slice(1).map((b,i)=>{
        const d=scale((marks[i].pos+b.pos)*.5)-1;
        advance+=d;
        mass+=Math.abs(d);
        return d;
      });
      if(mass<.55)continue;
      const bias=(Math.round(advance)-advance)/mass;
      if(Math.abs(bias)>.32)continue;
      let phase=0, next=1;
      for(let j=1;j<marks.length;j++){
        const a=marks[j-1], b=marks[j];
        const inc=1+delta[j-1]+Math.abs(delta[j-1])*bias;
        while(next<=phase+inc+1e-8){
          const f=clamp((next++-phase)/inc,0,1);
          grid.push({pos:mix(a.pos,b.pos,f),src:f<.5?a:b});
        }
        phase+=inc;
      }
      if(grid.length<4)continue;
      // Adjacent Hann half-windows sum to one. Mix each interval once,
      // avoiding a full-length weight buffer and a normalization pass.
      // Both endpoint marks coincide with the original signal.
      for(let j=1;j<grid.length;j++){
        const a=grid[j-1], b=grid[j];
        const da=a.src.pos-a.pos, db=b.src.pos-b.pos;
        if(Math.abs(da)+Math.abs(db)<1e-6)continue;
        const first=Math.ceil(a.pos), omega=Math.PI/(b.pos-a.pos);
        const step=2*Math.cos(omega);
        let prev=Math.cos((first-1-a.pos)*omega), now=Math.cos((first-a.pos)*omega);
        for(let i=first;i<b.pos;i++){
          const u=i+da, v=i+db;
          const x=u<start+2 || u>=end-3 ? input[i] : cubic(input,u);
          const y=v<start+2 || v>=end-3 ? input[i] : cubic(input,v);
          const edge=ease(Math.min(i-start,end-1-i)/(.012*rate));
          output[i]=mix(input[i],mix(x,y,.5-.5*now),edge);
          const next=step*now-prev;
          prev=now;
          now=next;
        }
      }
    }
    return output;
  }
  globalThis.HarmonyVoice = {render,sustain,shiftLead};
})();
