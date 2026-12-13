// An original 8-bar melody. Generate a voiced vowel in memory so that the demo
// goes through the very same pitch detection and arrangement as an import.
function summerNight(rate) {
  const phrases = [
    [[60,1],[64,1],[67,1.5],[69,.5],[67,1],[64,2]],
    [[62,1],[65,1.5],[69,.5],[72,1.5],[71,.5],[67,2]],
    [[64,1.5],[67,.5],[69,1],[72,1],[74,1],[72,2]],
    [[69,1],[65,1],[64,1.5],[62,1.5],[60,2.5]]
  ];
  const samples = new Float32Array(rate * 16);
  let seed = 3517, air = 0;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1;
  const tau = 2 * Math.PI;
  phrases.forEach((phrase, j) => {
    let at = Math.round((j * 4 + .12) * rate), phase = 0, prev;
    phrase.forEach(([midi, beats], i) => {
      const len = Math.round(beats * rate / 2);
      const frequency = m => 440 * Math.pow(2, (m - 69) / 12);
      // Vary the mouth shape between "oo" and "ah" on each onset.
      const color = [0, .55, 1, .35, .75, .45][(i + j) % 6];
      const harmonics = Array.from({length: 17}, (_, k) => {
        const f = frequency(midi) * (k + 1);
        const peak = (center, width) => Math.exp(-.5 * ((f - center) / width) ** 2);
        return (.46 + 1.58 * peak(400 + color * 280, 125) + 1.12 * peak(920 + color * 300, 185)
          + .74 * peak(2740, 240) + .34 * peak(3440, 160)) / Math.pow(k + 1, 1.48);
      });
      const scale = .54 / Math.sqrt(harmonics.reduce((s,v) => s + v*v, 0));
      for (let k = 0; k < len; k++) {
        const t = k / rate, remaining = (len - k) / rate;
        const glide = (prev == null ? -.55 : prev - midi) * (Math.max(0, 1 - t / .045) ** 2);
        const pitch = midi + glide + .14 * Math.min(1, t * 3) * Math.sin(32*t + j) + .04 * Math.sin(t*9);
        phase = (phase + tau * frequency(pitch) / rate) % tau;
        let sum = 0;
        for (let h=0; h<harmonics.length; h++) sum += harmonics[h] * Math.sin(phase * (h+1) + h*.35);
        const attack = .5 - .5 * Math.cos(Math.PI * Math.min(1, t / (i === 0 ? .18 : .068)));
        const release = .5 - .5 * Math.cos(Math.PI * Math.min(1, remaining / (i===phrase.length-1 ? .31 : .071)));
        const swell = (.52 + .40 * Math.sin(k / len * Math.PI) + .075 * Math.sin(t * 34))
          * (.80 + .20 * Math.cos(i * 2.4 + j + 1.95));
        air = .64 * air + .36 * noise();
        samples[at + k] = attack * release * swell * (sum * scale + air * (.016 + .057 * Math.exp(-t * 34)));
      }
      prev = midi;
      at += len;
    });
  });
  return samples;
}
if (typeof module !== 'undefined') module.exports = summerNight;
