'use strict';
const fs=require('node:fs'),path=require('node:path');
const src=path.resolve(__dirname,'../src');
const assert=require('node:assert/strict'), test=require('node:test');
for(const name of ['pitch','arrange','expressive','voice','phrasing'])require(path.join(src,name+'.js'));
const R=48000, freq=m=>440*2**((m-69)/12), midi=f=>69+12*Math.log2(f/440);
function synth(d,fn) {
 let phase=0;
 return Float32Array.from({length:R*d},(_,i)=>{
  const t=i/R,[m,h=[1,.19,.10],level=.35]=fn(t);
  phase+=2*Math.PI*freq(m)/R;
  return level*h.reduce((s,a,k)=>s+a*Math.sin(phase*(k+1)+k*.4),0);
 });
}
function measure(x,t,window=.06) {
 let first,last,count=0;
 for(let i=Math.round((t-window/2)*R);i<Math.round((t+window/2)*R);i++){
  if(x[i]>=0&&x[i-1]<0){last=i-x[i]/(x[i]-x[i-1]);first??=last;count++}
 }
 return count>2?midi(R*(count-1)/(last-first)):null;
}
const analyze=x=>HarmonyPitch.analyze(x,R);
const sequence=x=>analyze(x).notes.map(n=>n.midi);
test('gentle tuning cannot drift past a sustained original in either direction',()=>{
  for(const c of [30,-30]){
    const x=synth(4,()=>[60+c/100]),a=analyze(x);
    a.guide=a.notes;
    const y=HarmonyPhrasing.retune(x,R,a);
    assert.equal(x.length,y.length);
    for(const t of [.2,.5,1,2,2.5,3,3.5]){
      const error=(measure(y,t)-60)*100;
      assert.ok(Math.abs(error)<12 && error*c>=0,'error='+error+' cents at '+t);
    }
    assert.ok(Math.abs(measure(y,3.94)-60-c/100)<.025);
  }
});
test('the five sustained notes do not join a deep slide inside a single lead note',()=>{
  const x=synth(2,t=>[60-2.5*Math.exp(-(((t-1)/.075)**2))]);
  const a=analyze(x);
  a.guide=a.notes=[{start:0,end:2,midi:60}];
  for(const [i,midi] of [48,55,64,67,57].entries()){
    const y=HarmonyVoice.render(x,R,a,[{start:0,end:2,midi}],i,false);
    assert.ok(Math.abs(measure(y,1,.042)-midi)<.30);
    assert.ok(Math.abs(measure(y,1.45,.042)-midi)<.1);
  }
});
test('anchor a weak fundamental without flattening an intentional octave',()=>{
  for(const d of [.18,.4,.7,1]){
    const x=synth(3,t=>[60,(t>=1&&t<1+d)?[.04,1,.01,.15]:[1,.3,.2]]);
    assert.deepEqual(sequence(x),[60]);
    assert.deepEqual(sequence(synth(3,t=>[t>=1&&t<1+d?72:60])),[60,72,60]);
  }
});
test('a distant quiet whistle after silence is not an extra sung note',()=>{
  const x=synth(3,t=>t<1?[60]:t<2?[60,[1],0]:[85,[1],.007]);
  assert.deepEqual(sequence(x),[60]);
});
test('weak pitch path gives a caution and clean tone does not',()=>{
  const a=analyze(synth(1,()=>[60]));
  assert.equal(HarmonyPitch.caution(a.frames),false);
  assert.equal(HarmonyPitch.caution(a.frames.map(f=>({...f,confidence:.52}))),true);
});
test('a short isolated pickup leaves space and never needs a cloned ornament',()=>{
  const p=HarmonyExpressive.arrange([{start:0,end:.18,midi:60}],'0:maj');
  assert.equal(p.parts.length,5);
  assert.ok(p.parts.every(notes=>notes.length===0));
  const q=HarmonyExpressive.arrange([{start:0,end:1,midi:60}],'0:maj');
  assert.ok(q.parts[1].length>0);
  assert.equal(q.parts[3].length,0);
});
test('the default UI protects lead pitch, and key changes preserve the original lead samples',()=>{
  const studio=fs.readFileSync(path.join(src,'studio.js'),'utf8');
  assert.match(studio,/mode=score\?'chart':'bloom',tune=false/);
  const worker=require('../build.cjs')().split('id="worker">')[1].split('</script>')[0];
  const input=synth(1.6,t=>[60+.24+(t>.7?2:0)]);
  function run(key,tune){
    let msg;
    const self={postMessage(v){if(!v.progress)msg=v;}};
    new Function('self',worker)(self);
    self.onmessage({data:{samples:input.slice(),key,mode:'bloom',tune}});
    assert.ok(!msg.error,msg.error);
    return msg;
  }
  const a=run('0:maj',false), b=run('2:maj',false), c=run('0:maj',true);
  assert.deepEqual(a.raw,b.raw);
  assert.deepEqual(a.tracks[0],b.tracks[0]);
  assert.deepEqual(a.tracks[0],c.tracks[0]);
  assert.notDeepEqual(a.tracks[0],c.tuned);
});
test('a silent prefix changes only absolute score timestamps, not the melody, key or voicing',()=>{
  const x=synth(2.4,t=>[[60.33,61.6,63.86,65.5,67.27,63.7][Math.floor(t/.4)]]);
  const run=(v,d)=>{
    const p=HarmonyExpressive.score(v,R,analyze(v));
    const canonical=a=>a.map(n=>[n.name??n.midi,Math.round(R*n.start)-d,Math.round(R*n.end)-d]);
    return [p.key,canonical(p.guide),canonical(p.chords),...p.parts.map(canonical)];
  };
  const expected=run(x,0);
  for(const d of [48,240,427,1920,14257]){
    const y=new Float32Array(x.length+d);y.set(x,d);
    assert.deepEqual(run(y,d),expected);
  }
});
test('a very quiet edit prefix before a strong entry does not re-harmonize the phrase',()=>{
  const x=synth(2.4,t=>[[60.33,61.6,63.86,65.5,67.27,63.7][Math.floor(t/.4)]]);
  const score=v=>HarmonyExpressive.score(v,R,analyze(v));
  const a=score(x);
  for(const pad of [96,240,423]){
    const y=new Float32Array(x.length+pad);
    for(let i=0;i<pad;i++)y[i]=.0001*Math.cos(i*3.14);
    y.set(x,pad);
    const b=score(y);
    assert.equal(b.key,a.key);
    assert.deepEqual(b.chords.map(c=>c.name),a.chords.map(c=>c.name));
    assert.deepEqual(b.parts.map(p=>p.map(n=>n.midi)),a.parts.map(p=>p.map(n=>n.midi)));
  }
});

test('low-level pre-roll cannot move the grid of a softly attacked phrase',()=>{
  const x=synth(2.4,t=>[[60.33,61.6,63.86,65.5,67.27,63.7][Math.floor(t/.4)]]);
  for(let i=0;i<960;i++)x[i]*=.002+.998*(i/960)**2;
  const score=(v,offset)=>{
    const p=HarmonyExpressive.score(v,R,analyze(v));
    return [p.key,...[p.guide,p.chords,...p.parts].map(line=>line.map(n=>
      [n.name??n.midi,Math.round(n.start*R)-offset,Math.round(n.end*R)-offset]))];
  };
  const ref=score(x,0);
  for(const count of [48,240,427,14257]){
    const y=new Float32Array(count+x.length);
    for(let i=0;i<count;i++)y[i]=.0013*Math.cos(2.843*i);
    y.set(x,count);
    assert.deepEqual(score(y,count),ref);
  }
});

test('a held cadence leaves room between the ornament and answer, including low registers',()=>{
  for(const m of [60,72]){
    const p=HarmonyExpressive.arrange([{start:0,end:.65,midi:m+4},{start:.65,end:1.25,midi:m+2},
      {start:1.25,end:5.25,midi:m}],'0:maj');
    const bass=p.parts[0].at(-1),turn=p.parts[3].at(-1),reply=p.parts[4].at(-1);
    assert.ok(reply.start>=4.1 && reply.end===5.25);
    assert.ok(turn.end<=reply.start);
    if(m===60)assert.ok(reply.midi-bass.midi>2);
    else{
      assert.equal(p.chords.at(-1).name,'Cadd9');
      assert.equal(p.chords.at(-1).start,reply.start);
      assert.equal(p.chords.at(-2).name,'C');
    }
  }
});
