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
