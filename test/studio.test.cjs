const test = require('node:test');
const assert = require('node:assert/strict');
const build = require('../build.cjs');
const html = build();
const code = html.split('id="worker">')[1].split('</script>')[0];

function render(data) {
  let result;
  const self = {postMessage(message) { if(!message.progress) result=message; }};
  new Function('self',code)(self);
  self.onmessage({data});
  return result;
}

test('the public page starts in English with an empty session', () => {
  assert.match(html,/<html lang="en">/);
  assert.match(html,/<title>Drifter Harmony<\/title>/);
  assert.match(html,/id="embedded"><\/script>/);
  assert.match(html,/data-locale="zh"/);
  assert.doesNotMatch(html, /<script[^>]+src=|\bfetch\(|\bXMLHttpRequest\b|navigator\.sendBeacon/);
});

test('the synthetic demo produces the same six parts in both languages', () => {
  const en=render({locale:'en',mode:'bloom'});
  const zh=render({locale:'zh',mode:'bloom'});
  assert.equal(en.duration,16);
  assert.equal(en.tracks.length,6);
  assert.ok(en.notes.every(part=>part.length>0));
  assert.deepEqual(en.notes,zh.notes);
  assert.deepEqual(en.chords,zh.chords);
  for(const [i,wave] of en.tracks.entries()) {
    assert.equal(wave.length,48000*en.duration);
    assert.ok(wave.every(Number.isFinite) && wave.some(x=>x!==0));
    assert.ok(Buffer.from(wave.buffer).equals(Buffer.from(zh.tracks[i].buffer)));
  }
  const classic=render({mode:'classic'});
  assert.equal(classic.tracks.length,6);
  assert.deepEqual(en.notes[0],classic.notes[0]);
});

test('silent input returns localized guidance', () => {
  for (const locale of ['en','zh']) {
    const {error}=render({locale,samples:new Float32Array(48000)});
    assert.match(error,locale==='en'?/silent/:/几乎没有声音/);
  }
});
