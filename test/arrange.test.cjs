const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/arrange.js');

test('an unsupported chromatic inflection stays on the lead, a sustained borrowed third can be voiced', () => {
  for (let shift = 0; shift < 12; shift++) {
    const tonic = 57 + shift;
    const key = (tonic % 12) + ':min';
    function middle(length) {
      const notes = [
        {start: 0, end: .5, midi: tonic},
        {start: .5, end: .5 + length, midi: tonic + 6},
        {start: .5 + length, end: 1.6, midi: tonic}
      ];
      const {harmony, phrases} = HarmonyArrange.plan(notes, key, true);
      const {phrase, plan} = phrases[0];
      const pitches = HarmonyArrange.voicing(phrase, plan, harmony, true)[1];
      return {scale: harmony.scale, chord: plan[1], pitches};
    }
    const passing = middle(.29);
    assert.equal(passing.chord.base, tonic % 12);
    assert.ok(passing.pitches.every(m => passing.scale.includes(m % 12)));
    const held = middle(.52);
    assert.ok(held.chord.borrowed);
    assert.equal(held.chord.tones[1], (tonic + 6) % 12);
    assert.ok(held.pitches.every(m => held.chord.tones.includes(m % 12)));
  }
});
