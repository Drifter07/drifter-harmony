const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/pitch.js');
const { analyze, segmentFrames } = HarmonyPitch;

// Phase-continuous partials with repeatable noise. Each sample takes
// [MIDI, gain, noise amplitude, partial amplitudes] from the score.
function sing(duration, score, rate = 48000) {
  let phase = 0, seed = 19;
  const vowel = [.6, .8, .45, .15, .22];
  const samples = new Float32Array(Math.round(rate * duration));
  for (let i = 0; i < samples.length; i++) {
    const [midi, gain = .2, noise = .01, partials = vowel] = score(i / rate);
    phase += 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / rate;
    let value = 0;
    for (let j = 0; j < partials.length; j++) {
      value += partials[j] * Math.sin((j + 1) * phase + .4 * j);
    }
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    samples[i] = gain * (value + noise * (seed / 2147483648 - 1));
  }
  return analyze(samples, rate);
}

test('a dominant second harmonic does not lift the singer by an octave', () => {
  const weak = [.1, 1, .06, .25];
  for (const pitch of [38, 48, 58, 68]) {
    const { notes, frames } = sing(1, () => [pitch, .2, .01, weak]);
    assert.deepEqual(notes.map(n => n.midi), [pitch]);
    assert.ok(frames.slice(3, -3).every(f => Math.abs(f.midi - pitch) < .1));
  }
  const { notes } = sing(2, t => t > .6 && t < 1.25 ? [55, .2, .01, weak] : [55]);
  assert.deepEqual(notes.map(n => n.midi), [55]);
});

test('short octave leaps, glides and high notes survive tracking', () => {
  for (const rate of [8000, 22050, 44100, 48000]) {
    const leap = sing(1, t => [t >= .4 && t < .55 ? 67 : 55], rate);
    assert.deepEqual(leap.notes.map(n => n.midi), [55, 67, 55]);
  }
  const glide = sing(1, t => [49 + 12 * Math.max(0, Math.min(1, (t - .4) / .2))]);
  assert.deepEqual(glide.notes.map(n => n.midi), [49, 61]);
  assert.ok(Math.abs(glide.frames[50].midi - 55) < .15);
  assert.deepEqual(sing(.5, () => [84]).notes.map(n => n.midi), [84]);
});

test('wide vibrato keeps the sung contour and the underlying note sequence', () => {
  const line = [55, 57, 59, 60, 62, 64, 66, 67, 69, 71, 72, 74, 72, 71, 69, 67, 65, 64, 62, 60];
  const { notes, frames, hop } = sing(7, t => [line[Math.floor(t / .35)] + .85 * Math.sin(10 * Math.PI * t)]);
  assert.deepEqual(notes.map(n => n.midi), line);
  assert.ok(frames[5].midi > 55.75 && frames[15].midi < 54.25);
  frames.forEach(Object.freeze);
  assert.deepEqual(segmentFrames(frames, hop, 7), notes);
});

test('weak noisy leakage is rejected while a soft clear vowel remains', () => {
  const { notes, frames } = sing(2, t => t < .5 ? [55] : t < 1 ? [59, .004, 2.8]
    : t < 1.5 ? [60, .004] : [62]);
  assert.deepEqual(notes.map(n => n.midi), [55, 60, 62]);
  assert.equal(frames[75].midi, null);
  assert.ok(Math.abs(frames[125].midi - 60) < .1);
});

test('a weak fundamental can fade into H2 without a temporary octave leap', () => {
  const weak = [.125, 1, .08, .1], hidden = [.02, 1, .02, .05];
  const { notes, frames } = sing(1, t => t < .4 || t > .59 ? [70]
    : [70, .2, .01, t < .44 || t > .55 ? weak : hidden]);
  assert.deepEqual(notes.map(n => n.midi), [70]);
  assert.ok(Math.abs(frames[50].midi - 70) < .2);
});

test('a faint noisy whistle after a long pause does not become a note', () => {
  const { notes } = sing(3, t => t < 1 ? [55] : t < 2.6 ? [55, 0] : [86, .002, .8]);
  assert.deepEqual(notes.map(n => n.midi), [55]);
});

test('brief bleed near the fifth does not pull a sustained vowel down an octave', () => {
  let seed = 19;
  const samples = Float32Array.from({ length: 48000 }, (_, i) => {
    const t = i / 48000, phase = 2 * Math.PI * 293.66477 * t;
    const voice = Math.sin(phase) + .3 * Math.sin(2 * phase) + .2 * Math.sin(3 * phase);
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const bleed = .24 * Math.sin(1.47 * phase) + seed / 2147483648 - 1;
    return .3 * (voice + (t > .3 && t < .6 ? bleed : 0));
  });
  assert.deepEqual(analyze(samples, 48000).notes.map(n => n.midi), [62]);
});

test('a shorter competing period needs support from both sides of a vowel', () => {
  const samples=Float32Array.from({length:48000},(_,i)=>{
    const w=2*Math.PI*349*i/48000;
    const echo=i>=22080 && i<25920 ? .34*Math.sin(.6*w) : 0;
    return .3*(Math.sin(w)+.3*Math.sin(2*w)+echo);
  });
  const {notes}=analyze(samples,48000);
  assert.deepEqual(notes.map(n=>n.midi),[65]);
  const jump=sing(1,t=>[t>=.4 && t<.5 ? 37 : 65]);
  assert.deepEqual(jump.notes.map(n=>n.midi),[65,37,65]);
});

test('a real octave descent retains its quiet fundamental even when H2 dominates', () => {
  const partials = [.15, 1, .09, .2];
  for (const pitch of [47, 60, 68]) {
    const { notes } = sing(2.5, t => t >= .7 && t < 1.2
      ? [pitch, .2, .01, partials] : [pitch + 12]);
    assert.deepEqual(notes.map(n => n.midi), [pitch + 12, pitch, pitch + 12]);
  }
});

test('an isolated quiet vowel keeps its harmonics while a pure whistle drops out', () => {
  for (const pitch of [42, 76]) {
    for (const pickup of [true, false]) {
      const { notes } = sing(2.5, t => {
        const time = pickup ? t : 2.5 - t;
        return time < .35 ? [pitch, .006, 0, [1, .4, .2, .1]]
          : time < .86 ? [60, 0] : [60];
      });
      assert.deepEqual(notes.map(n => n.midi), pickup ? [pitch, 60] : [60, pitch]);
    }
  }
  const whistle = sing(2.5, t => t < .35 ? [85, .006, 0, [1]] : t < .86 ? [60, 0] : [60]);
  assert.deepEqual(whistle.notes.map(n => n.midi), [60]);
});
