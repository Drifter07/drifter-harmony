const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../src/spectrum.js'), 'utf8');
const spectrum = Function('RATE', src + '\nreturn spectrum;')(48000);

// Compute a few pixels by direct summation, independent of FFT packing.
function pixel(x, center, bin) {
  let re = 0, im = 0;
  for (let i = 0; i < 2048; i++) {
    const phase = 2 * Math.PI * i / 2048;
    const v = (x[center + i - 1024] || 0) * (.5 - .5 * Math.cos(phase));
    re += v * Math.cos(phase * bin);
    im -= v * Math.sin(phase * bin);
  }
  const db = 10 * Math.log10(re*re + im*im + 1e-8);
  const l = Math.max(0, Math.min(1, (db + 30 + Math.min(14, bin*.12)) / 68));
  return Uint8ClampedArray.of(6 + 135*l**5, 15 + 231*l**1.72, 27 + 215*Math.min(1, l*1.38)**1.5, 255);
}

test('spectrogram preserves DC, mirrored bins and zero-padded edges', () => {
  let seed = 123;
  const x = Float32Array.from({length: 48000}, (_, i) => {
    seed = seed * 16807 % 2147483647;
    return .08 * (seed / 2147483647 - .5) + .018 * Math.cos(2*Math.PI*i/16);
  });
  const {width, stop, pixels} = spectrum(x);
  assert.deepEqual([width,stop,pixels.length], [768,236,768*236*4]);
  for (const col of [0, 1, 13, 114, 384, 753, 767]) {
    for (const bin of [0, 1, 2, 3, 7, 31, 32, 63, 64, 65, 127, 128, 129, 234, 235]) {
      const i = ((stop-1-bin) * width + col) * 4;
      const expected = pixel(x, Math.round(x.length * col / width), bin);
      assert.ok(expected.every((c,j) => Math.abs(c - pixels[i+j]) <= 1), 'column '+col+', bin '+bin);
    }
  }
});
