const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/arrange.js');
require('../src/expressive.js');

function melody(offset, degrees, lengths = []) {
  let end = 0;
  return degrees.map((n,i)=>{
    const start=end;
    end+=lengths[i]??.4;
    return {midi:offset+n,start,end};
  });
}
const at = (part,t) => part.find(n => n.start<=t && n.end>t);
const interval = (a,b) => Math.abs(a-b)%12;

test('a fragment can end on scale degree two without changing key', () => {
  for(let root=0;root<12;root++){
    const major = melody(48+root,[0,2,4,2,0,-5,0,2]);
    const minor = melody(48+root,[0,2,3,5,7,8,11,12]);
    assert.equal(HarmonyArrange.guessKey(major),root+':maj');
    assert.equal(HarmonyArrange.guessKey(minor),root+':min');
  }
});

test('a held raised fourth gets support, a brief approach does not redirect the chord', () => {
  for(let root=0;root<12;root++){
    const key=root+':maj';
    const phrase=length=>melody(60+root,[0,4,7,6,7,0],[.4,.55,.43,length,.38,.85]);
    const short=HarmonyExpressive.arrange(phrase(.07),key);
    assert.equal(at(short.chords,1.4).name,short.chords[0].name);
    const held=phrase(.48);
    const {parts,chords}=HarmonyExpressive.arrange(held,key);
    assert.notEqual(at(chords,1.6).name,chords[0].name);
    const lead=held[3].midi;
    for(const part of parts.slice(0,3)){
      const note=at(part,1.6);
      assert.ok(note && ![1,6,11].includes(interval(note.midi,lead)));
    }
  }
});

test('Bloom respects breaths and keeps all three foundation voices in order', () => {
  for(const offset of [38,53,67,78]){
    const line=melody(offset,[0,2,4,5,7,9,11,12]);
    const second=line.map(n=>({...n,start:n.start+4,end:n.end+4}));
    const {parts}=HarmonyExpressive.arrange([...line,...second]);
    assert.ok(parts.every(p=>p.length && !at(p,3.6)));
    for(const part of parts)part.forEach((n,i)=>{
      assert.ok(n.start<n.end && (!i||part[i-1].end<=n.start));
      assert.ok(n.midi>=20 && n.midi<=108);
    });
    for(const n of second.slice(2)){
      const [bass,mid,high]=parts.map(p=>at(p,n.start+.2)?.midi);
      assert.ok(bass<mid && mid<high);
    }
  }
});

test('a moving lead cannot pass the middle voice or leave a bass more than an octave below it', () => {
  const line=melody(55,[6,13,14,13,11,5,7,9,4,2,4,6,9],[.72,.28,.22,1,.64,.12,.16,.2,.19,.19,.28,.43,.71]);
  const {parts}=HarmonyExpressive.arrange(line,'4:maj');
  for(const n of line){
    const voices=parts.map(p=>at(p,(n.start+n.end)/2)?.midi);
    for(const [j,lo,hi] of [[0,-12,-7],[1,-9,-3],[2,3,9]]){
      if(voices[j]===undefined)continue;
      assert.ok(voices[j]-n.midi>=lo && voices[j]-n.midi<=hi);
    }
    for(const m of voices.filter(Number.isFinite))
      assert.ok(![1,6,11].includes(interval(m,n.midi)));
  }
});

test('an answering singer never jumps an octave between adjacent syllables', () => {
  const line=melody(61,[0,5,7,0,2,5,7,3,4,-2,0,-3,-5,-3],[.47,.16,.59,.52,.95,.14,.62,.15,.64,.2,.33,.77,.13,.37]);
  const answer=HarmonyExpressive.arrange(line,'1:maj').parts[4];
  for(let i=1;i<answer.length;i++){
    if(answer[i].start-answer[i-1].end<.24)
      assert.ok(Math.abs(answer[i].midi-answer[i-1].midi)<=5);
  }
});

test('a sharp phrase does not turn a borderline scale step into a borrowed chord', () => {
  const notes=melody(60,[0,2,4,6,7,9,7,6,4]);
  const frames=Array.from({length:360},(_,i)=>{
    const k=Math.floor(i/40);
    return {midi:notes[k].midi+(k===3 ? -.45 : k===7 ? .01 : .22),confidence:.99,t:i/100};
  });
  const guide=HarmonyExpressive.guide({notes,frames},'0:maj');
  assert.equal(guide[3].midi,65);
  assert.equal(guide[7].midi,66);
});

test('a descending slide does not supply a stable raised third for a whole borrowed chord', () => {
  const line=melody(60,[4,4,1,0,-1,0],[.3,.64,.43,.22,.6,.35]);
  const frames=Array.from({length:254},(_,i)=>({
    confidence:.98, midi:i<94 ? 64 : i<137 ? 61.8-1.7*(i-94)/43 : i<159 ? 60 : i<219 ? 59 : 60
  }));
  const withSlide=HarmonyExpressive.arrange(line,'0:maj',frames);
  assert.ok(!withSlide.chords.some(c=>c.name==='A'));
  for(let j=94;j<137;j++) frames[j].midi=61;
  assert.ok(HarmonyExpressive.arrange(line,'0:maj',frames).chords.some(c=>c.name==='A'));
});
