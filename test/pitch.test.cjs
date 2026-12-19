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
