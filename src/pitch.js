// Offline, monophonic analysis. Time is always measured in seconds from sample 0.
(() => {
  'use strict';

  const LOW_HZ = 53, HIGH_HZ = 1200;

  // A short windowed sinc before decimation keeps bright upper partials from
  // folding down into the vocal range. Remove DC and pad both ends with silence.
  function prepare(input, sampleRate) {
    const stride = Math.max(1, Math.floor(sampleRate / 8000));
    const rate = sampleRate / stride;
    const pad = Math.ceil(0.035 * rate);
    const signal = new Float32Array(Math.ceil(input.length / stride) + 2 * pad);
    const radius = 5 * stride;
    const kernel = new Float64Array(2 * radius + 1);
    const cutoff = Math.min(0.42, 3250 / sampleRate);
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = 0.54 + 0.46 * Math.cos(Math.PI * k / radius);
      const sinc = k ? Math.sin(2 * Math.PI * cutoff * k) / (Math.PI * k) : 2 * cutoff;
      sum += kernel[k + radius] = sinc * w;
    }
    const alpha = 1 - Math.exp(-2 * Math.PI * 40 / rate);
    let dc = 0;
    for (let i = 0, j = pad; i < input.length; i += stride, j++) {
      let x = 0;
      const end = Math.min(i + radius, input.length - 1);
      for (let k = Math.max(0, i - radius); k <= end; k++) {
        x += input[k] * kernel[k - i + radius];
      }
      x /= sum;
      if (!Number.isFinite(x)) x = 0;
      dc += alpha * (x - dc);
      signal[j] = x - dc;
    }
    const power = new Float64Array(signal.length + 1);
    for (let i = 0; i < signal.length; i++) power[i + 1] = power[i] + signal[i] ** 2;
    return { signal, power, pad, rate };
  }

  // Normalized square difference, using equal length windows centered about
  // the same instant for all trial periods. Keep competing peaks for tracking.
  function peaks(data, center, corr) {
    const { signal, power, rate } = data;
    const width = Math.round(0.026 * rate);
    const lo = Math.max(2, Math.floor(rate / HIGH_HZ));
    const hi = Math.ceil(rate / LOW_HZ);
    // Adjacent lag windows share their left or right edge. Accumulate
    // four correlations per pass, preserving the sample order in each sum.
    for (let lag = lo - 1; lag <= hi + 1; lag++) {
      const start = center - ((width + lag) >> 1);
      const end = start + width;
      let dot = 0;
      if ((width + lag) % 2 === 0 && lag + 3 <= hi + 1) {
        let b = 0, c = 0, d = 0;
        let x = signal[start - 1], y = signal[start + lag], z = signal[start + lag + 1];
        for (let j = start; j < end; j++) {
          const u = signal[j], v = signal[j + lag + 2];
          dot += u * y;
          b += u * z;
          c += x * z;
          d += x * v;
          x = u; y = z; z = v;
        }
        corr[lag++] = dot;
        corr[lag++] = b;
        corr[lag++] = c;
        corr[lag] = d;
      } else {
        for (let j = start; j < end; j++) dot += signal[j] * signal[j + lag];
        corr[lag] = dot;
      }
    }
    for (let lag = lo - 1; lag <= hi + 1; lag++) {
      const start = center - ((width + lag) >> 1);
      const end = start + width;
      const energy = power[end] - power[start] + (power[end + lag] - power[start + lag]);
      corr[lag] = 2 * corr[lag] / (energy + 1e-16);
    }

    const found = [];
    let best = 0;
    for (let k = lo; k <= hi; k++) {
      const a = corr[k - 1], b = corr[k], c = corr[k + 1];
      if (b < 0.41 || b < a || b <= c) continue;
      // Cosine interpolation is exact on a stable sinusoid. In particular it
      // avoids preferring an integer double-period over a half-sample peak.
      const omega = Math.acos(Math.max(-0.95, Math.min(1, (a + c) / (2 * b))));
      const d = omega < 0.01 ? 0.5 * (a - c) / (a + c - 2 * b)
        : Math.atan((c - a) / (2 * b * Math.sin(omega))) / omega;
      const period = k + d;
      const confidence = Math.min(1, b / Math.cos(omega * d));
      if (confidence < 0.48) continue;
      best = Math.max(best, confidence);
      // A pure sine gives omega * period = 2π. Higher partials sharpen the peak.
      found.push({ period, confidence, narrow: omega * period < 9 });
    }
    const candidates = [];
    let first;
    for (const peak of found) {
      if (peak.confidence < best - 0.17) continue;
      // Short periods can be poorly resolved at this sample rate. Refine
      // against a nearby higher multiple if its match is still strong.
      let lag = peak.period;
      const mult = Math.min(5, Math.floor(rate * 0.006 / lag));
      if (mult > 1) {
        const other = found.find(p => Math.abs(p.period - lag * mult) < 0.7 &&
          p.confidence >= peak.confidence - 0.1);
        if (other) lag = other.period / mult;
      }
      const midi = 69 + 12 * Math.log2(rate / (440 * lag));
      const confidence = peak.confidence;
      first ??= peak;
      const ratio = peak.period / first.period;
      // A near sinusoid can be H2. Only discount the octave penalty when
      // alternate cycles differ and the doubled period repeats reliably.
      const octave = Math.abs(ratio - 2) < 0.03 && first.narrow && first.period >= 9 &&
        confidence > 0.97 && confidence - first.confidence > 0.01;
      // Conversely, a clear first repeat should win even during a short
      // real octave leap. Keep a smaller margin for poorly resolved peaks.
      const margin = first.narrow || first.period < 12 ? 0.007 : 0.03;
      const clear = first.confidence > 0.96 && confidence - first.confidence < margin;
      const preference = octave ? 0.008 : (clear ? 0.08 : 0.04) * Math.log2(ratio);
      candidates.push({ midi, confidence, score: confidence - 0.6 - preference });
    }
    return candidates;
  }

  // A path through both voiced and unvoiced candidates avoids isolated octave
  // flips without quantizing the singer's pitch, portamento or vibrato.
  function track(data, frames, hop) {
    const { rate, pad } = data;
    const levels = frames.map(f => f.rms).sort((a, b) => a - b);
    const reference = Math.max(1e-5, levels[Math.floor(0.98 * levels.length)]);
    const gate = Math.max(1e-5, reference * 0.004);
    const corr = new Float64Array(Math.ceil(rate / LOW_HZ) + 2);
    let previous = [{ midi: null, total: 0 }];
    for (let i = 0; i < frames.length; i++) {
      const curr = frames[i].rms >= gate ? peaks(data, pad + Math.round(i * hop * rate), corr) : [];
      // Quiet breaths need a better periodic match than foreground vowels.
      const quiet = Math.max(0, 1 - frames[i].rms / (reference * 0.08));
      curr.push({ midi: null, confidence: 0, score: 0.16 * quiet });
      for (const p of curr) {
        p.total = -Infinity;
        for (const q of previous) {
          const cost = p.midi == null || q.midi == null
            ? (p.midi === q.midi ? 0 : 0.1)
            : Math.min(0.32, Math.abs(p.midi - q.midi) * 0.05);
          const total = q.total + p.score - cost;
          if (total > p.total) {
            p.total = total;
            p.parent = q;
          }
        }
      }
      previous = curr;
    }
    let selected = previous.reduce((a, b) => a.total > b.total ? a : b);
    for (let i = frames.length - 1; i >= 0; i--) {
      frames[i].midi = selected.midi;
      frames[i].confidence = selected.confidence;
      selected = selected.parent;
    }
  }

  // A short register excursion with close neighbours can be a harmonic
  // swap. At 10 ms per frame, check 50–600 ms excursions, allowing a
  // consonant gap of 80 ms. The surrounding 350 ms on each side must
  // support the same register before we look for a competing period.
  function repairPeriods(frames, data) {
    const corr = new Float64Array(Math.ceil(data.rate / LOW_HZ) + 2);
    for (let i = 1; i < frames.length; i++) {
      const m = frames[i].midi;
      if (m == null) continue;
      let a = i - 1;
      while (a >= 0 && frames[a].midi == null && i - a <= 8) a--;
      if (a < 0 || frames[a].midi == null) continue;
      const step = frames[a].midi - m;
      // A second source can make several cycles look like one. For
      // higher ratios require a very brief, nearly exact harmonic match.
      const ratio = step > 17 ? Math.round(2 ** (step / 12)) : 2;
      const delta = Math.sign(step) * 12 * Math.log2(ratio);
      if (ratio > 5 || Math.abs(step - delta) > (ratio > 2 ? .8 : 3.5)) continue;
      let b = i + 1;
      while (b < frames.length && b - i < 60 && frames[b].midi != null && Math.abs(frames[b].midi - m) < 4) b++;
      if (ratio > 2 && b - i > 13) continue;
      let right = b;
      while (right < frames.length && frames[right].midi == null && right - b < 8) right++;
      if (b - i < 5 || frames[right]?.midi == null || Math.abs(frames[right].midi - m - delta) > (ratio > 2 ? .8 : 3.5)) continue;
      let nearby = 0, support = 0;
      for (let j = Math.max(0, i - 35); j < Math.min(frames.length, b + 35); j++) {
        if ((j >= i && j < b) || frames[j].midi == null) continue;
        nearby++;
        if (Math.abs(frames[j].midi - m - delta) < 5) support++;
      }
      if (support < Math.max(12, nearby * 0.65)) continue;
      // A doubled period also fits real high notes. Require the longer
      // period to improve the fit, or a weak match when moving upward.
      let votes = 0;
      for (let k = i + 1; k < b - 1; k++) {
        const f = frames[k];
        const options = peaks(data, data.pad + Math.round(f.t * data.rate), corr);
        const alt = options.find(p => Math.abs(p.midi - f.midi - delta) < 0.4);
        if (alt && (ratio > 2 ? alt.confidence > .74 : delta > 0
          ? f.confidence < 0.96 && alt.confidence > f.confidence - 0.10
          : alt.confidence > 0.96 && alt.confidence > f.confidence + 0.015)) votes++;
      }
      if (votes >= Math.max(2, (b - i - 2) * (ratio > 2 ? .35 : delta > 0 ? .22 : .16))) {
        for (let k = i; k < b; k++) frames[k].midi += delta;
      }
      i = b - 1;
    }
  }

  // Probe one partial against local RMS in a six-cycle Hann window.
  // Only ambiguous octave or background candidates need this extra work.
  function partialAmplitude(data, f, multiple) {
    const hz = 440 * 2 ** ((f.midi - 69) / 12) * multiple;
    if (hz >= data.rate / 2) return 0;
    const phase = 2 * Math.PI * hz / data.rate;
    const radius = Math.round(3 * data.rate / hz * Math.max(1, multiple));
    const pos = data.pad + Math.round(f.t * data.rate);
    let re = 0, im = 0;
    for (let k = -radius; k <= radius; k++) {
      const y = (data.signal[pos + k] || 0) * (1 + Math.cos(Math.PI * k / radius));
      re += y * Math.cos(phase * k);
      im += y * Math.sin(phase * k);
    }
    return Math.hypot(re, im) / (radius * Math.max(1e-8, f.rms));
  }

  // Revisit octave islands only when the shorter periodicity also fits
  // and the surrounding line provides a register anchor.
  function checkOctaves(frames,data) {
    const corr=new Float64Array(Math.ceil(data.rate/LOW_HZ)+2);
    for(let i=0;i<frames.length;){
      if(frames[i].midi==null){i++;continue;}
      const first=frames[i].midi;
      let end=i+1;
      while(end<frames.length && frames[end].midi!=null &&
            Math.abs(frames[end].midi-first)<4.5)end++;
      const count=end-i;
      if(count<5 || count>115){i=end;continue;}
      const flank=(start,step)=>{
        const values=[];
        for(let j=0;j<34;j++){
          const f=frames[start+step*j];
          if(!f)break;
          if(f.midi==null){if(j>=11&&!values.length)break;continue;}
          if(f.confidence>=.8)values.push(f.midi);
        }
        return values.length<8 ? null : values.sort((x,y)=>x-y)[values.length>>1];
      };
      const L=flank(i-1,-1), R=flank(end,1);
      const middle=frames[i+(count>>1)].midi;
      const sides=[L,R].filter(x=>x!=null);
      const up=sides.length && sides.every(x=>Math.abs(x-middle-12)<4.2);
      const down=sides.length===2 && sides.every(x=>Math.abs(x-middle+12)<2.5);
      const continuous=i>0 && frames[i-1].midi!=null &&
        Math.abs(frames[i-1].midi-first-12)<.85;
      if((up && (sides.length===2 || (continuous && count<=40))) || down){
        const delta=up?12:-12, picks=[];
        let votes=0;
        for(let j=i;j<end;j++){
          const f=frames[j], candidates=peaks(data,data.pad+Math.round(f.t*data.rate),corr);
          const alt=candidates.find(p=>Math.abs(p.midi-f.midi-delta)<.38);
          picks.push(alt);
          if(!alt)continue;
          // A strong second harmonic alone cannot disprove a real lower note.
          if(up && alt.confidence>.78 && alt.confidence>f.confidence-.13 && partialAmplitude(data,f,1)<.07)votes++;
          if(down && alt.confidence>.982 && alt.confidence-f.confidence>.0018 && partialAmplitude(data,f,.5)>.025)votes++;
        }
        if(votes>=count*(sides.length===2?.65:.8)){
          for(let j=i;j<end;j++){
            const f=frames[j], alt=picks[j-i];
            f.midi=alt?.midi??f.midi+delta;
            f.confidence=Math.min(f.confidence,alt?.confidence??.65);
          }
        }
      }
      i=end;
    }
  }

  // A weak, isolated, stationary line well outside the local tessitura
  // may be electrical leakage. Do not discard quiet nearby melody notes.
  function rejectDistantTone(frames,data){
    const strong=frames.filter(f=>f.midi!=null && f.confidence>.86);
    if(!strong.length)return;
    const sorted=strong.map(f=>f.rms).sort((a,b)=>a-b);
    const ref=sorted[Math.floor(.85*sorted.length)];
    const mids=strong.filter(f=>f.rms>ref*.24).map(f=>f.midi).sort((a,b)=>a-b);
    if(mids.length<25)return;
    const center=mids[mids.length>>1];
    for(let i=0;i<frames.length;){
      if(frames[i].midi==null){i++;continue;}
      let end=i, low=Infinity, high=-Infinity, peak=0;
      while(end<frames.length && frames[end].midi!=null){
        const f=frames[end++];
        low=Math.min(low,f.midi);high=Math.max(high,f.midi);
        peak=Math.max(peak,f.rms);
      }
      if(end-i>=10 && high-low<.35 && Math.abs(center-(high+low)/2)>15 && peak<ref*.06 &&
        !frames.slice(Math.max(0,i-28),i).some(f=>f.midi!=null) &&
        !frames.slice(end,end+28).some(f=>f.midi!=null)){
        // Quiet, steady pickups can still have clear vocal harmonics.
        let support=0;
        for(let q=1;q<=3;q++){
          const f=frames[i+Math.floor((end-i)*q/4)];
          if(partialAmplitude(data,f,2)>=.12 || partialAmplitude(data,f,3)>=.12)support++;
        }
        if(support<2){
          for(let k=i;k<end;k++){frames[k].midi=null;frames[k].confidence=0;}
        }
      }
      i=end;
    }
  }

  // Reject isolated, weak pitches far outside the nearby singer's register.
  // This helps in pauses with a resonant room or a faint backing part. Keep
  // quiet notes that are strongly periodic or reach the foreground themselves.
  function removeBackground(frames, hop) {
    const radius = Math.round(1.5 / hop);
    // The recording-wide reference catches noise far from the last note.
    // A periodic or locally supported quiet phrase is still protected.
    const foreground = frames.filter(f => f.midi != null && f.confidence > 0.9)
      .map(f => f.rms).sort((a, b) => a - b);
    const weak = (foreground[Math.floor(foreground.length * 0.8)] || 0) * 0.02;
    const keep = frames.map((f, i) => {
      if (f.midi == null || f.confidence > 0.96) return true;
      let loud = 0;
      for (let j = Math.max(0, i - radius); j < Math.min(frames.length, i + radius); j++) {
        const g = frames[j];
        if (g.confidence < 0.85 || g.rms < 3.5 * f.rms) continue;
        if (Math.abs(f.midi - g.midi) < 10.5) return true;
        loud++;
      }
      return loud < 8 && f.rms >= weak;
    });
    frames.forEach((f, i) => {
      if (!keep[i]) {
        f.midi = null;
        f.confidence = 0;
      }
    });
  }

  // Evaluate how much a frame tells us about the held pitch, not how audible
  // it is. Glides can be loud and very periodic, but have no sustained center.
  // Never overwrite the measured pitch: the renderer still needs every bend.
  function evidence(run, hop) {
    const support = Math.round(0.05 / hop);
    const context = Math.round(0.22 / hop);
    const flank = Math.max(1, Math.round(0.03 / hop));
    const weights = run.map((f, i) => {
      let peak = f.rms || 0, count = 0;
      let low = f.midi, high = f.midi, movement = 0, step = 0;
      const first = Math.max(0, Math.min(i - context, run.length - 1 - 2 * context));
      for (let j = first; j <= Math.min(first + 2 * context, run.length - 1); j++) {
        if (Math.abs(i - j) <= context) peak = Math.max(peak, run[j].rms || 0);
        if (Math.abs(i - j) <= support && Math.abs(f.midi - run[j].midi) <= 0.39) count++;
        low = Math.min(low, run[j].midi);
        high = Math.max(high, run[j].midi);
        const jump = j > first ? Math.abs(run[j].midi - run[j - 1].midi) : 0;
        movement += jump;
        step = Math.max(step, jump);
      }
      const dwell = Math.min(1, Math.max(0.15, (count * hop - 0.025) / 0.04));
      const salience = peak ? Math.min(1, (f.rms ?? peak) / (peak * 0.45)) : 1;
      const quality = Math.max(0.1, Math.min(1, ((f.confidence ?? 1) - 0.55) / 0.4));
      // Broad vibrato can dwell for a while at both extremes. Look for
      // smooth repeated reversals in a narrow register, not stepped trills.
      const vibrato = high - low < 2.4 && movement > 5 && step < 45 * hop;
      const before = f.midi - run[Math.max(0, i - flank)].midi;
      const after = run[Math.min(run.length - 1, i + flank)].midi - f.midi;
      const glide = before * after > 0 && Math.min(Math.abs(before), Math.abs(after)) > 0.26 &&
        high - low > 2.4 && movement < 1.35 * (high - low);
      return quality * salience * (vibrato ? 0.5 : dwell * dwell * (glide ? 0.08 : 1));
    });

    // An isolated low-confidence octave flip with an immediate return is
    // unlikely to be a note. A strong, clearly articulated leap still counts.
    for (let i = 1; i < run.length; i++) {
      const jump = Math.abs(run[i].midi - run[i - 1].midi);
      if (Math.min(Math.abs(jump - 12), Math.abs(jump - 19)) > 1.2) continue;
      let end = i, quality = 0;
      while (end < run.length && (end - i) * hop < 0.15 && Math.abs(run[end].midi - run[i].midi) < 1.5) {
        quality += run[end].confidence ?? 1;
        end++;
      }
      if (end < run.length && Math.abs(run[end].midi - run[i - 1].midi) < 1.5 &&
          quality / (end - i) < 0.9) weights.fill(0, i, end);
    }
    return weights;
  }

  // A short, cleanly stepped note deserves a lower change cost than a
  // semitone crossing during a vowel. Check for stable pitch on both sides.
  function boundaryCost(run, start, hop) {
    if (start <= 0) return 0;
    if (run[start].t - run[start - 1].t > 1.5 * hop) return 1.8;
    if (Math.abs(run[start].midi - run[start - 1].midi) > 0.55) {
      const before = run[start - 1].midi, after = run[start].midi;
      let stable = true;
      for (let k = 1; k <= Math.round(0.03 / hop); k++) {
        if (Math.abs(before - run[start - 1 - k].midi) > 0.28 ||
            Math.abs(after - run[start + k].midi) > 0.28) stable = false;
      }
      if (stable) return 2.6;
    }
    return 4.7;
  }

  // Detect two smooth half cycles returning to the same pitch. Use
  // their midpoint for note decisions only, never in the measured F0.
  function centerVibrato(run, hop, pitches, weights) {
    let a = 0, b = 0;
    for (let i = 1; i + 1 < run.length; i++) {
      const d = run[i].midi - run[i - 1].midi;
      if (Math.abs(d) > 45 * hop || run[i].t - run[i - 1].t > hop * 1.5 || run[i].confidence < 0.8) {
        a = b = i;
        continue;
      }
      if (d * (run[i + 1].midi - run[i].midi) > 0) continue;
      const swing = Math.abs(run[i].midi - run[b].midi);
      if (Math.abs(run[i].midi - run[a].midi) < 0.25 &&
          Math.min(b - a, i - b) * hop >= 0.065 && Math.max(b - a, i - b) * hop <= 0.145 &&
          swing > 0.75 && swing < 2.3) {
        const center = (run[i].midi + run[a].midi + 2 * run[b].midi) / 4;
        pitches.fill(center, a, i + 1);
        for (let j = a; j <= i; j++) weights[j] = Math.max(weights[j], 0.55);
      }
      a = b; b = i;
    }
  }

  // Fit stable notes to each phrase. For every target pitch, compare continuing
  // the current note against starting a new one MIN frames ago. Each new note
  // costs extra, so vibrato stays in the frame data without fragmenting notes.
  function segment(run, hop, duration, notes) {
    const MIN = Math.max(2, Math.round(0.07 / hop));
    if (run.length < MIN) return;
    const pitches = run.map(f => f.midi);
    const low = Math.floor(Math.min(...pitches));
    const size = Math.ceil(Math.max(...pitches)) - low + 1;
    const costs = new Float64Array(size).fill(Infinity);
    const recent = new Float64Array(size);
    const paths = Array(size).fill(null);
    const optimum = [{ cost: 0, end: 0 }];
    const weights = evidence(run, hop);
    centerVibrato(run, hop, pitches, weights);
    // A capped absolute error favors the singer's median instead of pulling
    // the note toward an initial overshoot.
    const error = (i, target) => Math.min(Math.abs(pitches[i] - target), 1.6) * weights[i] * hop / 0.01;
    for (let i = 0; i < run.length; i++) {
      const start = i + 1 - MIN;
      const penalty = optimum[start] ? boundaryCost(run, start, hop) : Infinity;
      let best = 0;
      for (let j = 0; j < size; j++) {
        const e = error(i, low + j);
        recent[j] += e;
        if (start > 0) recent[j] -= error(start - 1, low + j);
        costs[j] += e;
        if (optimum[start] && costs[j] > optimum[start].cost + penalty + recent[j]) {
          paths[j] = optimum[start];
          costs[j] = optimum[start].cost + penalty + recent[j];
        }
        if (costs[j] < costs[best]) best = j;
      }
      if (start >= 0) optimum[i + 1] = { cost: costs[best], end: i + 1, midi: best + low, parent: paths[best] };
    }

    let node = optimum[run.length];
    const phrase = [];
    while (node.end) {
      let from = node.parent.end, to = node.end - 1;
      // Do not force a distant scoop or long release onto the target chord.
      const anchored = i => Math.abs(run[i].midi - node.midi) < 1.1 && weights[i] >= 0.2;
      let left = from, right = to;
      while (left <= right && !anchored(left)) left++;
      while (right >= left && !anchored(right)) right--;
      if (left <= right) {
        while (left > from && Math.abs(run[left - 1].midi - node.midi) <= 2) left--;
        while (right < to && Math.abs(run[right + 1].midi - node.midi) <= 2) right++;
        from = left;
        to = right;
      }
      if (to - from + 1 < MIN) { node = node.parent; continue; }
      const first = run[from];
      const last = run[to];
      const start = Math.max(0, (Math.round(first.t / hop) - 0.5) * hop);
      const end = Math.min(duration, (Math.round(last.t / hop) + 0.5) * hop);
      if (end > start) phrase.push({ start, end, midi: node.midi });
      node = node.parent;
    }
    notes.push(...phrase.reverse());
  }

  function segmentFrames(frames, hop = 0.01, duration = frames.length * hop) {
    if (!Number.isFinite(hop) || hop <= 0 || !Number.isFinite(duration)) {
      throw new RangeError(tr('Invalid pitch frame time.','无效的音高帧时间'));
    }
    const notes = [];
    let run = [];
    for (const f of frames) {
      if (!Number.isFinite(f.midi) || f.midi < 0 || f.midi > 127 ||
          !Number.isFinite(f.t) || f.t < 0 || f.t >= duration) continue;
      if (run.length && f.t - run[run.length - 1].t > 0.035 + hop) {
        segment(run, hop, duration, notes);
        run = [];
      }
      run.push(f);
    }
    segment(run, hop, duration, notes);
    return notes;
  }

  function analyze(samples, sampleRate) {
    if (!Number.isFinite(sampleRate) || sampleRate < 4000) throw new Error(tr('Use a sample rate of at least 4 kHz.','请使用采样率至少为 4 kHz 的音频'));
    const frames = [], hop = 0.01;
    if (!samples.length) return { frames, notes: [], hop };
    const data = prepare(samples, sampleRate);
    const { power, rate, pad } = data;
    const duration = samples.length / sampleRate;
    const half = Math.round(rate * hop);
    for (let i = 0; i * hop < duration; i++) {
      const center = pad + Math.round(i * hop * rate);
      const rms = Math.sqrt((power[center + half] - power[center - half]) / (2 * half));
      frames.push({ t: i * hop, midi: null, confidence: 0, rms });
    }
    track(data, frames, hop);
    repairPeriods(frames, data);
    checkOctaves(frames,data);
    removeBackground(frames, hop);
    rejectDistantTone(frames,data);
    return { frames, notes: segmentFrames(frames, hop, duration), hop };
  }

  // A playback suggestion, not a classifier of the recording or singer.
  // A continuous background together with a weak pitch path makes the
  // automatic voicing unsafe as a first mix. Never change saved mixes.
  function caution(frames){
    const levels=frames.map(f=>f.rms).sort((a,b)=>a-b);
    const q=p=>levels[Math.floor(levels.length*p)]||1e-9;
    const pitches=frames.filter(f=>f.midi!=null);
    if(pitches.length<16)return true;
    const below=pitches.filter(f=>f.confidence<.90).length/pitches.length;
    let jumps=0;
    for(let j=1;j<pitches.length;j++){
      const a=pitches[j-1],b=pitches[j];
      if(b.t-a.t<.15 && Math.abs(b.midi-a.midi)>8)jumps++;
    }
    return below>.54 || (q(.08)/q(.95)>.062 &&
      (below>.28 || jumps>Math.max(2,frames.length*.005)));
  }

  globalThis.HarmonyPitch = { analyze, segmentFrames, caution };
})();
