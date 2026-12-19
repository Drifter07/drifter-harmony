// Offline, deterministic arrangement. Keep timings in the source recording's seconds.
(function () {
  'use strict';

  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const MINOR = [0, 2, 3, 5, 7, 8, 10];
  const pc = n => ((n % 12) + 12) % 12;
  const duration = n => n.end - n.start;
  const breath = (a, b) => !a || !b || b.start - a.end >= .24;
  const best = (items, cost) => items.reduce((a, b) => cost(a) <= cost(b) ? a : b);

  // Short scoops and isolated octave jumps stay in the lead. In particular a
  // quick pickup cannot pull the whole ensemble into a new octave or key.
  function structuralNotes(notes) {
    const kept = notes.filter((n, i) => {
      if (duration(n) >= .28) return true;
      const near = [notes[i - 1], notes[i + 1]].filter(x => x && Math.abs(x.start - n.start) < 1.5);
      return !near.length || near.some(x => Math.abs(x.midi - n.midi) < 10);
    });
    const retained = new Set(kept);
    return notes.flatMap((n, i) => {
      if (kept.length && !retained.has(n)) return [];
      // A same-pitch tie can bridge an unvoiced consonant, never a rejected pitch.
      const prev = notes[i - 1];
      const tie = prev && retained.has(prev) && n.start - prev.end <= .085001;
      return [{ ...n, tie }];
    });
  }

  function weight(n) {
    const t = duration(n);
    return Math.min(t, 1.6) * Math.min(1, t / .34);
  }

  function guessKey(notes) {
    if (!notes.length) return '0:maj';
    const counts = Array(12).fill(0);
    notes.forEach((n, i) => {
      counts[pc(n.midi)] += weight(n) * (breath(n, notes[i + 1]) ? 1.35 : 1);
    });
    let score = -Infinity, key;
    for (const minor of [false, true]) {
      const weights = minor ? [1, -1.4, .28, .77, -1.25, .38, -1.3, .83, .32, -.78, .37, .02]
        : [1, -1.4, .35, -1.2, .78, .47, -1.25, .84, -1, .4, -.7, .24];
      for (let root = 0; root < 12; root++) {
        let s = counts.reduce((sum, w, j) => sum + w * weights[pc(j - root)], 0);
        // A fragment often stops on the dominant or a suspended second.
        // Give a complete tonic triad more weight than an isolated last note.
        const third = pc(root + (minor ? 3 : 4));
        const support = Math.min(counts[root], counts[third], counts[pc(root+7)]);
        s += Math.min(.85, 1.6 * support);
        if (pc(notes[0].midi) === root) s += Math.min(.32, weight(notes[0]));
        const end = notes[notes.length - 1];
        if (pc(end.midi) === root) s += Math.min(.65 + Math.min(.45, support), 3.6 * weight(end));
        if (s > score) { score = s; key = root + (minor ? ':min' : ':maj'); }
      }
    }
    return key;
  }

  function tonality(key) {
    if (!/^(?:[0-9]|10|11):(maj|min)$/.test(key)) throw new RangeError('Invalid key');
    const root = Number(key.split(':')[0]);
    const minor = key.endsWith(':min');
    const scale = (minor ? MINOR : MAJOR).map(x => pc(root + x));
    const sharp = [2, 4, 7, 9, 11].includes(pc(root + (minor ? 3 : 0)));
    const names = (sharp ? 'C C♯ D D♯ E F F♯ G G♯ A A♯ B' : 'C D♭ D E♭ E F G♭ G A♭ A B♭ B').split(' ');
    const chords = [];
    function triad(degree, third, bias) {
      const base = scale[degree];
      chords.push({
        base, degree, bias, name: names[base] + (third === 3 ? 'm' : ''),
        tones: [base, pc(base + third), pc(base + 7)]
      });
    }
    scale.forEach((base, i) => {
      if (pc(scale[(i + 4) % 7] - base) !== 7) return; // skip diminished triads
      triad(i, pc(scale[(i + 2) % 7] - base), [0, .27, .42, .1, .08, .19, .2][i]);
    });
    if (minor) triad(4, 4, .18); // dominant with raised leading tone
    return { scale, chords };
  }

  // First determine harmonic rhythm, independently of register or voice leading.
  // Each state ends a whole chord span. A short slide costs very little within
  // that span, so it does not generate a new borrowed chord at every semitone.
  function fit(n, chord, bloom) {
    const tone = chord.tones.indexOf(pc(n.midi));
    const interval = pc(n.midi - chord.base);
    const tension = tone >= 0 ? 0 : [2, 9].includes(interval) ? 2.2
      : [5, 10].includes(interval) ? 2.65 : 3.65;
    // A held non-chord tone can make even a correctly detected key sound
    // wrong. Prefer a different harmony when it would rub against a triad.
    const rub = bloom && tone < 0 && duration(n) >= .18 &&
      chord.tones.some(t => [1, 6, 11].includes(pc(n.midi - t)));
    // The Bloom ranges omit seconds and sevenths. For a sustained 9th
    // over a major triad this may exclude BOTH the root and the third.
    // Price that before choosing a long chord, not after voicing it.
    const identityMissing=bloom && duration(n)>=.25 && chord.tones.slice(0,2)
      .every(p=>[1,2,6,10,11].includes(pc(n.midi-p)));
    return weight(n) * (chord.bias + tension + (rub ? 2.8 : 0) + (identityMissing ? 4.6 : 0));
  }

  function change(a, b) {
    if (a === b) return Infinity;
    if (a.degree === 4 && b.degree === 0) return .26;
    if (a.degree === 0 && b.degree === 4) return .51;
    if (a.degree === 3 && b.degree === 0) return .61;
    if (pc(b.base - a.base) === 5 || (a.degree === 3 && b.degree === 4)) return .56;
    return .83;
  }

  function progression(notes, chords, bloom) {
    const length = notes.length;
    const paths = [[]];
    const localCosts = chords.map(c => notes.map(n => fit(n, c, bloom)));
    for (let end = 1; end <= length; end++) {
      const last = notes[end - 1];
      paths[end] = chords.map((c, j) => {
        // The step from scale degree two to a held tonic has a
        // natural short dominant, even inside a slower progression.
        const cadence = bloom && end === length-1 && c.degree === 4 &&
          pc(last.midi - chords[0].base) === 2 && duration(last) >= .38 &&
          pc(notes[end].midi) === chords[0].base && duration(notes[end]) >= .55;
        const minSpan = bloom && !c.borrowed && !cadence ? .76 : .58;
        let cost = Infinity, prev, from, sum = 0;
        for (let i = end - 1; i >= 0; i--) {
          sum += localCosts[j][i];
          const span = last.end - notes[i].start;
          const short = (i || end < length) ? Math.max(0, minSpan - span) * 2.4 : 0;
          const local = sum + short - (cadence ? .62 : 0);
          if (sum > cost + (cadence ? 1.12 : .5)) break; // accumulated fit can only increase
          if (!i) {
            const onset = c.degree === 0 && c.tones.includes(pc(notes[0].midi)) ? -.33 : 0;
            if (local + onset < cost) { cost = local + onset; prev = null; from = 0; }
          } else {
            for (const a of paths[i]) {
              const score = a.cost + change(a.c, c) + local + (bloom && !c.borrowed && !a.c.borrowed ? .24 : 0);
              if (score < cost) { cost = score; prev = a; from = i; }
            }
          }
        }
        if (end === length) {
          if (c.degree === 0 && c.tones.includes(pc(last.midi))) cost -= .55;
          if (!c.tones.includes(pc(last.midi))) cost += Math.min(.65, 1.6 * weight(last));
        }
        return { c, cost, prev, from, end };
      });
    }
    const plan = Array(length);
    for (let p = best(paths[length], a => a.cost); p; p = p.prev) {
      plan.fill(p.c, p.from, p.end);
    }
    return plan;
  }

  // Within an established chord a singer can sustain a common tone, leave
  // out a fifth or use an inversion. Keep pitch shifting within an octave
  // wherever possible. A quick chromatic pickup may pass a major seventh
  // above a stationary bass, but avoid holding that interval on a long note.
  function positions(n, chord, scale, bloom) {
    const p = n.midi;
    function tones(offsets) {
      const values = offsets.map(d => p + d);
      const exact = values.filter(v => chord.tones.includes(pc(v)));
      return exact.length ? exact : values.filter(v => scale.includes(pc(v)));
    }
    // For Bloom a chord can outlast several moving syllables. Keep each
    // singer on their own side of the melody. Prefer an in-key passing
    // tone when keeping a chord tone would force a large leap.
    if (bloom) {
      const candidates = (offsets) => offsets.map(d => p+d).filter(m => m>=20 && m<=108);
      const lows = candidates([-12,-9,-8,-7]);
      const mids = candidates([-3,-4,-5,-7,-8,-9]);
      const highs = candidates([3,4,5,7,8,9]);
      const tone = m => chord.tones.includes(pc(m));
      // Doubling a chromatic pickup an octave down can turn a passing
      // inflection into a new bass harmony. Keep borrowed chord tones free.
      const outside = m => tone(m) ? 0 : scale.includes(pc(m)) ? 1.8 : 7;
      const clash = (a,b) => [1,6,11].includes(pc(a-b));
      const rows = [];
      for (const l of lows) for (const m of mids) {
        if (m-l<3 || clash(l,m)) continue;
        for (const h of highs) {
          if (clash(h,l) || clash(h,m)) continue;
          const pitches = [l,m,h];
          const heard = pitches.map(pc);
          const missing = chord.tones.reduce((sum,t,i) => sum +
            (t===pc(p) || heard.includes(t) ? 0 : [1.8,1.45,.6][i]),0);
          const spread = .11*Math.abs(p-l-10) + .21*Math.abs(p-m-4) + .17*Math.abs(h-p-4);
          const range = .18*(Math.max(0,40-l) + Math.max(0,h-80));
          const bass = pc(l)===chord.base ? 0 : .8;
          const absent = chord.tones.slice(0,2).every(t=>t!==pc(p) && !heard.includes(t));
          const cost = (absent ? 2.8 : 0) + spread + range + bass + missing + outside(l) + outside(m) + outside(h)
            + (3-new Set(heard).size)*.32;
          rows.push({pitches,cost:cost*Math.min(1.5,Math.max(.28,2.5*duration(n)))});
        }
      }
      if (rows.length) return rows.sort((a,b)=>a.cost-b.cost).slice(0,12);
    }
    const lows = tones(duration(n) < .21 ? [-12, -9, -8, -7, -10, -11] : [-12, -9, -8, -7, -10]);
    const mids = tones([-3, -4, -5, -7, -8, -9, -2, -6]);
    const highs = tones([3, 4, 5, 7, 8, 9, 2, 6]);
    const rows = [];
    for (const l of lows) for (const m of mids) for (const h of highs) {
      if (m - l < 3) continue;
      const pitches = [l, m, h];
      const heard = [l, m, h, p].map(pc);
      const missing = chord.tones.reduce((s, t, i) => s + (heard.includes(t) ? 0 : [1.5, 1.35, .72][i]), 0);
      const bass = pc(l) === chord.base ? 0 : pc(l) === chord.tones[1] ? .72 : .83;
      const spacing = .08 * Math.abs(p - l - 10) + .11 * Math.abs(p - m - 4)
        + .14 * Math.abs(h - p - 4) + .72 * Math.max(0, h - p - 7);
      const clash = [p - m, h - p].reduce((s, d) => s + (d === 2 || d === 6 ? .87 : 0), 0);
      const range = .16 * (Math.max(0, 40 - l) + Math.max(0, h - 80));
      rows.push({ pitches, cost: (bass + spacing + clash + range + missing) * Math.min(1.4, 2.3 * duration(n)) });
    }
    return rows;
  }

  function voicing(notes, plan, key, bloom=false) {
    let previous = [];
    notes.forEach((n, i) => {
      const current = positions(n, plan[i], key.scale, bloom);
      for (const b of current) {
        if (pc(b.pitches[0]) === plan[i].base && (i === notes.length - 1 || !i)) b.cost -= .75;
        let cost = Infinity;
        for (const a of previous) {
          let score = a.cost;
          for (let j = 0; j < 3; j++) {
            const move = Math.abs(b.pitches[j] - a.pitches[j]);
            if (move) score += bloom
              ? .34 + move * .12 + .52 * Math.max(0,move-5)
              : .19 + move * .13 + .34 * Math.max(0, move - 4);
          }
          if (bloom) {
            const moving=b.pitches.filter((m,j)=>m!==a.pitches[j]).length;
            const parallel=b.pitches.every((m,j)=>Math.sign(m-a.pitches[j])===Math.sign(n.midi-notes[i-1].midi));
            if(moving===3)score+=parallel?.72:.35;
            if(moving && duration(n)<.19)score+=.22*moving;
          }
          if (score < cost) { cost = score; b.prev = a; }
        }
        if (b.prev) b.cost += cost;
      }
      previous = current;
    });
    const path = [];
    for (let p = best(previous, a => a.cost); p; p = p.prev) path.push(p.pitches);
    return path.reverse();
  }

  function append(part, start, end, midi) {
    const prev = part[part.length - 1];
    if (prev && prev.midi === midi && start - prev.end < .00001) prev.end = end;
    else part.push({ start, end, midi });
  }

  // Tie repeated pitches, including over slides, without dropping the attack
  // of a short syllable in the middle of a sung word.
  function backing(notes, path, voice, part) {
    const stable = [];
    notes.forEach(({start, end, tie}, i) => {
      const last = stable[stable.length - 1], midi = path[i][voice];
      if (tie && last?.midi === midi) last.end = end;
      else stable.push({start, end, midi});
    });
    // Let the top voice enter after the first syllable in a longer line.
    // Enter on an onset instead of cutting a syllable in half.
    if (voice === 2 && notes[notes.length - 1].end - notes[0].start > 1.9 && stable.length > 1) {
      const onset = notes.find(n => n.start >= notes[0].start + .32);
      if (onset && onset.start - notes[0].start < .85 && stable[0].start < onset.start) {
        if (stable[0].end - onset.start >= .14) stable[0].start = onset.start;
        else stable.shift();
      }
    }
    part.push(...stable);
  }

  // A high neighbor-tone turn at a sustained syllable. Keep the little run
  // inside the vowel and avoid a semitone against any of the other singers.
  function ornaments(notes, path, plan, key, part) {
    for (let i = 0; i < notes.length;) {
      let k = i, next = i + 1;
      while (next < notes.length && notes[next].start - notes[i].start < 2.9) {
        if (duration(notes[next]) >= duration(notes[k])) k = next;
        next++;
      }
      const n = notes[k], p = n.midi, {tones} = plan[k], voices = path[k];
      const safe = v => v >= p + 2 && v <= p + 9 && key.scale.includes(pc(v))
        && voices.every(t => ![1, 11].includes(pc(v - t)));
      const prior = part[part.length - 1]?.midi ?? p + 5;
      const choices = [4, 3, 5, 7, 8, 9].map(d => p + d).filter(safe).map(target => {
        const turn = [2, -2, 1, -1].map(d => target + d).find(safe);
        const cost = .21 * Math.abs(target - prior) + (turn == null ? 1.8 : 0)
          + (target === voices[2] ? 1.2 : 0) + (tones.includes(pc(target)) ? 0 : 1.3)
          + .55 * Math.max(0, target - p - 7);
        return { target, turn, cost };
      });
      const {target, turn} = choices.length ? best(choices, x => x.cost) : { target: voices[2] };
      const len = Math.min(.9, duration(n)), t = Math.max(n.start, n.end - len);
      if (len >= .43 && turn != null) {
        append(part, t, t + len * .34, target);
        append(part, t + len * .34, t + len * .61, turn);
        append(part, t + len * .61, n.end, target);
      } else if (len >= .27 && turn != null) {
        append(part, t, t + len * .45, turn);
        append(part, t + len * .45, n.end, target);
      } else if (len >= .21 || !part.length) {
        append(part, t, n.end, target);
      }
      i = next;
    }
  }

  // A quieter lower answer enters after the lead. Prefer an unused chord
  // tone, or a diatonic sixth/ninth if it makes the line easier to sing.
  function responses(notes, path, plan, key, part) {
    let last, activeUntil = -Infinity;
    let next = notes[0].start + .43;
    const longest = best(notes, n => -duration(n));
    notes.forEach((n, i) => {
      if (n !== longest && (duration(n) < .24 || n.start < next)) return;
      if (n.start >= activeUntil) activeUntil = n.start + .68;
      const {tones, base} = plan[i];
      const pitches = path[i];
      const choices = [-7, -8, -5, -4, -3, -9].map(d => n.midi + d).filter(v => {
        const color = [2, 9].includes(pc(v - base)) && key.scale.includes(pc(v));
        return (tones.includes(pc(v)) || color) && pitches.every(t => ![1, 11].includes(pc(v - t)));
      });
      const midi = choices.length ? best(choices, v =>
        .25 * Math.abs(v - (last ?? n.midi - 6)) + (pitches.includes(v) ? 1.5 : 0)
        + (tones.includes(pc(v)) ? 0 : .52)) : pitches[1];
      const start = n.start + Math.min(duration(n) * .28, last == null ? .22 : .1);
      append(part, start, n.end, midi);
      last = midi;
      if (n.end >= activeUntil) next = n.end + .55;
    });
  }

  // Both styles share phrase boundaries, but use different entrances and ornaments.
  function plan(input, key = 'auto', bloom = false, frames) {
    function settled(n) {
      if (!frames) return true;
      // A descending slide may round to a chromatic third without ever
      // settling there. Require support across most of the note interior.
      const lo = Math.ceil((n.start + .035) * 100);
      const hi = Math.floor((n.end - .035) * 100);
      let count = 0;
      for (let i=lo; i<hi; i++) {
        const f = frames[i];
        if (f?.midi != null && f.confidence >= .75 && Math.abs(f.midi - n.midi) <= .42) count++;
      }
      return count >= (hi-lo)*.67;
    }
    const notes = structuralNotes(input);
    if (key === 'auto') key = guessKey(notes);
    const harmony = tonality(key), phrases = [];
    for (let i = 0; i < notes.length;) {
      let end = i + 1;
      while (end < notes.length && !breath(notes[end - 1], notes[end])) end++;
      const phrase = notes.slice(i, end);
      const chords = harmony.chords.slice();
      // Borrow a parallel third only when a sustained chromatic melody
      // actually supplies it. Brief anticipations keep the original key.
      if (bloom) for (const c of harmony.chords) {
        const minor = c.name.endsWith('m'), third = pc(c.base + (minor ? 4 : 3));
        if (chords.some(x => x.tones[1] === third) || harmony.scale.includes(third)) continue;
        if (phrase.some(n => duration(n) >= .28 && pc(n.midi) === third && settled(n))) {
          chords.push({...c, tones:[c.base, third, c.tones[2]], bias:.52,borrowed:true,
            name:minor ? c.name.slice(0,-1) : c.name+'m'});
        }
      }
      phrases.push({phrase, plan:progression(phrase, chords, bloom)});
      i = end;
    }
    return {key, harmony, phrases};
  }

  function arrange(input, requested = 'auto') {
    const {key, harmony, phrases} = plan(input, requested);
    const parts = [[], [], [], [], []], chords = [];
    for (const {phrase, plan} of phrases) {
      const path = voicing(phrase, plan, harmony);
      plan.forEach((c, j) => {
        const n = phrase[j];
        if (j && plan[j - 1] === c) chords[chords.length - 1].end = n.end;
        else chords.push({ start: n.start, end: n.end, name: c.name });
      });
      for (let j = 0; j < 3; j++) backing(phrase, path, j, parts[j]);
      ornaments(phrase, path, plan, harmony, parts[3]);
      responses(phrase, path, plan, harmony, parts[4]);
    }
    return { key, chords, parts };
  }

  globalThis.HarmonyArrange = { arrange, guessKey: notes => guessKey(structuralNotes(notes)), plan, voicing };
})();
